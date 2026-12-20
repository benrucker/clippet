import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { NO_THUMB, type MicState, type ThumbResult } from "@shared/types";
import { thumbUrl } from "@shared/urls";
import { FFMPEG, run } from "./ffmpeg";
import { userFile } from "./jsonFile";
import { probe } from "./probe";

// Thumbnails are cached on disk, keyed by path + mtime + size, so a re-exported
// clip gets a fresh one and everything else is generated exactly once. The same
// pass listens to the microphone track, so a clip that recorded no voice can be
// flagged in the grid.

const CONCURRENCY = 3;
/** Hex digits of the cache key, which is also the image's file name. */
const KEY_LENGTH = 24;
const IMAGE_NAME = new RegExp(`^[a-f0-9]{${KEY_LENGTH}}\\.jpg$`);

const thumbsDir = (): string => userFile("thumbs");
const indexFile = (): string => path.join(thumbsDir(), "index.json");

/** The cached image a thumbnail URL names, or null when the name is not one of ours. */
export function thumbPath(name: string): string | null {
  return IMAGE_NAME.test(name) ? path.join(thumbsDir(), name) : null;
}

interface Entry {
  d: number;
  mic: MicState;
}
/** Bare numbers are entries written before the microphone check existed. */
type Index = Record<string, Entry | number>;

/** A track that never rises above this is a muted or unplugged microphone, not a quiet room. */
const SILENCE_DB = -70;

let index: Promise<Index> | null = null;
let indexTimer: NodeJS.Timeout | null = null;
const pending = new Map<string, Promise<ThumbResult>>();
const queue: (() => Promise<void>)[] = [];
let active = 0;

/** One read, however many thumbnails are asked for at once: every caller shares the same object. */
function loadIndex(): Promise<Index> {
  index ??= (async () => {
    await fs.mkdir(thumbsDir(), { recursive: true });
    try {
      return JSON.parse(await fs.readFile(indexFile(), "utf-8")) as Index;
    } catch {
      return {};
    }
  })().catch((e: unknown) => {
    // The folder could not be made. Let the next request try again.
    index = null;
    throw e;
  });
  return index;
}

function saveIndexSoon(idx: Index): void {
  if (indexTimer) return;
  indexTimer = setTimeout(() => {
    indexTimer = null;
    fs.writeFile(indexFile(), JSON.stringify(idx)).catch(() => {});
  }, 1500);
}

function pump(): void {
  while (active < CONCURRENCY && queue.length) {
    // Newest request first: whatever just scrolled into view matters most.
    const job = queue.pop()!;
    active++;
    void job().finally(() => {
      active--;
      pump();
    });
  }
}

/** Runs `job` once one of the CONCURRENCY slots is free. */
function enqueue<T>(job: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    queue.push(() => job().then(resolve, reject));
    pump();
  });
}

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

export function ensureThumb(clip: string): Promise<ThumbResult> {
  const existing = pending.get(clip);
  if (existing) return existing;

  const p = (async (): Promise<ThumbResult> => {
    const idx = await loadIndex();
    const st = await fs.stat(clip);
    const key = createHash("sha1").update(`${clip}|${st.mtimeMs}|${st.size}`).digest("hex").slice(0, KEY_LENGTH);
    const name = `${key}.jpg`;
    const out = path.join(thumbsDir(), name);
    const url = thumbUrl(name);
    // An entry only counts while its image is still on disk.
    const entry = idx[key];
    const known = entry !== undefined && (await exists(out)) ? entry : undefined;
    if (typeof known === "object") return { url, duration: known.d, mic: known.mic };

    return enqueue(async () => {
      // A bare duration means the image is there and only the microphone check is missing.
      const [duration, mic] = await Promise.all([known ?? generate(clip, out), micState(clip)]);
      idx[key] = { d: duration, mic };
      saveIndexSoon(idx);
      return { url, duration, mic };
    });
  })()
    .catch((): ThumbResult => NO_THUMB)
    .finally(() => pending.delete(clip));

  pending.set(clip, p);
  return p;
}
