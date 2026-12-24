import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileKey, NO_THUMB, type MicState, type ThumbResult, type VideoFile } from "@shared/types";
import { thumbUrl } from "@shared/urls";
import { FFMPEG, run } from "./ffmpeg";
import { jsonCache, userFile } from "./jsonFile";
import { oneAtATime, pool } from "./pool";
import { probe } from "./probe";

// Thumbnails are cached on disk, keyed by path + mtime + size, so a file that
// changes gets a fresh one and everything else is generated exactly once. The
// same pass listens to the microphone track, so a recording with no voice on it
// can be flagged in the grid.

const CONCURRENCY = 3;
/** Hex digits of the cache key, which is also the image's file name. */
const KEY_LENGTH = 24;
const IMAGE_NAME = new RegExp(`^[a-f0-9]{${KEY_LENGTH}}\\.jpg$`);

const THUMBS = "thumbs";
const thumbsDir = (): string => userFile(THUMBS);

/** The cached image a thumbnail URL names, or null when the name is not one of ours. */
export function thumbPath(name: string): string | null {
  return IMAGE_NAME.test(name) ? path.join(thumbsDir(), name) : null;
}

interface Entry {
  d: number;
  mic: MicState;
  /** The file the image is of. An entry written before the cache was pruned has none. */
  p?: string;
}

const keyOf = (file: Pick<VideoFile, "path" | "mtimeMs" | "size">): string =>
  createHash("sha1").update(fileKey(file)).digest("hex").slice(0, KEY_LENGTH);

/** A track that never rises above this is a muted or unplugged microphone, not a quiet room. */
const SILENCE_DB = -70;

/**
 * What is known of each image, by its cache key. A bare number is an entry
 * written before the microphone check existed. Thumbnails can keep coming for
 * minutes, as a library is scrolled through for the first time.
 */
const index = jsonCache<Entry | number>(`${THUMBS}/index.json`, { every: 1500 });
const making = oneAtATime<ThumbResult>();
/** Newest request first: whatever just scrolled into view matters most. */
const enqueue = pool(CONCURRENCY);

export const flushThumbs = index.flush;

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

function parseDuration(stderr: string): number {
  const m = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
}

async function generate(clip: string, out: string): Promise<number> {
  const tail = ["-an", "-sn", "-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "5", "-y", out];
  // Instant replays are saved right after the moment worth keeping, so a frame
  // near the end represents the clip better than the first one.
  let r = await run(FFMPEG, ["-hide_banner", "-sseof", "-6", "-i", clip, ...tail]);
  if (!(await exists(out))) {
    r = await run(FFMPEG, ["-hide_banner", "-i", clip, ...tail]);
  }
  if (!(await exists(out))) throw new Error("no frame");
  return parseDuration(r.stderr);
}

async function micState(clip: string): Promise<MicState> {
  try {
    const mic = (await probe(clip)).audio.find((t) => t.mic);
    if (!mic) return "none";
    // oxfmt-ignore
    const r = await run(FFMPEG, [
      "-hide_banner", "-nostats", "-vn", "-sn", "-dn",
      "-i", clip,
      "-map", `0:a:${mic.index}`,
      "-af", "volumedetect",
      "-f", "null", "-",
    ]);
    const db = /max_volume:\s*(-?[\d.]+|-?inf) dB/.exec(r.stderr)?.[1];
    if (!db) return "none";
    const peak = db.includes("inf") ? -Infinity : Number(db);
    return peak <= SILENCE_DB ? "silent" : "ok";
  } catch {
    return "none";
  }
}

/** Where a file's image is kept, and what is known of it. Fails if the file is gone. */
async function cached(
  clip: string,
): Promise<{ key: string; name: string; out: string; known: Entry | number | undefined }> {
  const st = await fs.stat(clip);
  const key = keyOf({ path: clip, mtimeMs: st.mtimeMs, size: st.size });
  const name = `${key}.jpg`;
  const out = path.join(thumbsDir(), name);
  // An entry only counts while its image is still on disk.
  const entry = index.get(key);
  return { key, name, out, known: entry !== undefined && (await exists(out)) ? entry : undefined };
}

async function thumbOf(clip: string): Promise<ThumbResult> {
  await fs.mkdir(thumbsDir(), { recursive: true });
  const { key, name, out, known } = await cached(clip);
  const url = thumbUrl(name);
  if (typeof known === "object") return { url, duration: known.d, mic: known.mic };

  return enqueue(async () => {
    // A bare duration means the image is there and only the microphone check is missing.
    const [duration, mic] = await Promise.all([known ?? generate(clip, out), micState(clip)]);
    index.set(key, { d: duration, mic, p: clip });
    return { url, duration, mic, fresh: known === undefined };
  });
}

export function ensureThumb(clip: string): Promise<ThumbResult> {
  return making(clip, () => thumbOf(clip).catch((): ThumbResult => NO_THUMB));
}

/**
 * The image already made of a file, or null if none is made yet. It never makes
 * one, so it does not wait for ffmpeg. Fails if the file is gone.
 */
export async function madeThumb(clip: string): Promise<string | null> {
  const { out, known } = await cached(clip);
  return known === undefined ? null : out;
}

/**
 * Drops the images of files that are gone or have changed, so they do not pile
 * up. `files` is every file a whole scan has just found. Only files that
 * `scanned` covers are dropped: the images of another library folder wait for
 * the user to go back to it.
 */
export async function pruneThumbs(files: readonly VideoFile[], scanned: (path: string) => boolean): Promise<void> {
  const found = new Map(files.map((file) => [keyOf(file), file.path]));
  // An entry from before paths were kept gets the path of the file that still claims it.
  for (const [key, p] of found) {
    const entry = index.get(key);
    if (typeof entry === "object" && entry.p === undefined) index.set(key, { ...entry, p });
  }
  const dropped = index.keepOnly(
    (key, entry) => found.has(key) || (typeof entry === "object" && entry.p !== undefined && !scanned(entry.p)),
  );
  await Promise.all(dropped.map((key) => fs.rm(path.join(thumbsDir(), `${key}.jpg`), { force: true }).catch(() => {})));
}
