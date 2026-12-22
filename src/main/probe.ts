import fs from "node:fs/promises";
import { CLIP_TAGS } from "@shared/ffgraph";
import { fileKey, type AudioTrackInfo, type ClipOrigin, type RecordingInfo } from "@shared/types";
import { FFPROBE, run } from "./ffmpeg";

interface ProbeStream {
  codec_type?: string;
  codec_name?: string;
  pix_fmt?: string;
  channels?: number;
  duration?: string;
  tags?: Record<string, string>;
}

// Muxers stamp these on every track; they say nothing about the content.
const GENERIC = /^(sound|audio|video|media)\s*handler?$|^soundhandle$|^iso media/i;

function nameTracks(streams: ProbeStream[]): AudioTrackInfo[] {
  return streams.map((s, index) => {
    const title = s.tags?.title?.trim();
    const handler = s.tags?.handler_name?.trim();
    let name = title || (handler && !GENERIC.test(handler) ? handler : "");
    let hint = `Track ${index + 1}`;
    if (!name) {
      // ShadowPlay leaves its tracks untitled; with "separate both tracks" on,
      // it writes system audio first and the microphone second.
      if (streams.length === 2) {
        name = index === 0 ? "System audio" : "Microphone";
      } else {
        name = `Track ${index + 1}`;
        hint = s.codec_name?.toUpperCase() ?? "";
      }
    }
    return {
      index,
      mic: /\bmic(rophone)?\b/i.test(name),
      name,
      hint,
      channels: s.channels || 2,
    };
  });
}

export async function probe(file: string): Promise<RecordingInfo> {
  // oxfmt-ignore
  const r = await run(FFPROBE, [
    "-v", "error",
    "-show_entries",
    "stream=codec_type,codec_name,pix_fmt,channels,duration:stream_tags=title,handler_name:format=duration",
    "-of", "json",
    file,
  ]);
  if (r.code !== 0) {
    // ffprobe leads its complaint with the path, which whoever asked already has.
    const reason = r.stderr.trim().split("\n").pop()?.replace(`${file}: `, "");
    throw new Error(reason || "Could not read this file");
  }
  const data = JSON.parse(r.stdout) as { streams?: ProbeStream[]; format?: { duration?: string } };
  const streams = data.streams ?? [];
  const video = streams.find((s) => s.codec_type === "video");
  if (!video) throw new Error("This file has no video stream");
  const duration = Number(data.format?.duration) || Number(video.duration) || 0;
  if (!(duration > 0)) throw new Error("Could not determine the length");
  return {
    path: file,
    duration,
    pixFmt: video.pix_fmt ?? "",
    audio: nameTracks(streams.filter((s) => s.codec_type === "audio")),
  };
}

/** What `probe` gave for each file it has read here, by the file as it was then. */
const reads = new Map<string, Promise<RecordingInfo>>();

/**
 * `probe`, run once for a file for as long as the file stays as it is. ffprobe takes about 50 ms.
 * A recording is read when it is pointed at, so that opening it does not wait for that.
 */
export async function probeOnce(file: string): Promise<RecordingInfo> {
  const stat = await fs.stat(file).catch(() => null);
  // ffprobe says what is wrong with a file that cannot be read.
  if (!stat) return probe(file);
  const key = fileKey({ path: file, mtimeMs: stat.mtimeMs, size: stat.size });
  const known = reads.get(key);
  if (known) return known;
  const reading = probe(file);
  reads.set(key, reading);
  // A read that failed is made again the next time.
  reading.catch(() => reads.delete(key));
  return reading;
}

/**
 * Where a clip came from, as its own tags say. A file without them, or one
 * that cannot be read, has no source.
 */
export async function clipOrigin(file: string): Promise<ClipOrigin> {
  // oxfmt-ignore
  const r = await run(FFPROBE, [
    "-v", "error",
    "-show_entries", `format_tags=${Object.values(CLIP_TAGS).join(",")}`,
    "-of", "json",
    file,
  ]);
  let tags: Record<string, string> = {};
  try {
    tags = (JSON.parse(r.stdout) as { format?: { tags?: Record<string, string> } }).format?.tags ?? {};
  } catch {
    /* not a file ffprobe can read */
  }
  const start = Number(tags[CLIP_TAGS.start]);
  const end = Number(tags[CLIP_TAGS.end]);
  return {
    source: tags[CLIP_TAGS.source] || null,
    range: start >= 0 && end > start ? { start, end } : null,
  };
}
