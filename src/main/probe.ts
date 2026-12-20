import type { AudioTrackInfo, ClipInfo } from "@shared/types";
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

export async function probe(file: string): Promise<ClipInfo> {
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
    throw new Error(reason || "Could not read this clip");
  }
  const data = JSON.parse(r.stdout) as { streams?: ProbeStream[]; format?: { duration?: string } };
  const streams = data.streams ?? [];
  const video = streams.find((s) => s.codec_type === "video");
  if (!video) throw new Error("This file has no video stream");
  const duration = Number(data.format?.duration) || Number(video.duration) || 0;
  if (!(duration > 0)) throw new Error("Could not determine the clip length");
  return {
    path: file,
    duration,
    pixFmt: video.pix_fmt ?? "",
    audio: nameTracks(streams.filter((s) => s.codec_type === "audio")),
  };
}
