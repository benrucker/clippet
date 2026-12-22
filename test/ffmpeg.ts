// ffmpeg and ffprobe, for the tests that make their own videos or measure what the app made.

import { spawnSync } from "node:child_process";
import path from "node:path";
import ffmpegPath from "ffmpeg-static";
import ffprobe from "ffprobe-static";

export const FFMPEG = ffmpegPath as unknown as string;
export const FFPROBE = ffprobe.path;

/** Runs one of them to its end, and gives what it printed. */
export function run(bin: string, args: string[]): Buffer {
  const r = spawnSync(bin, args, { maxBuffer: 1 << 28, windowsHide: true });
  if (r.status !== 0) throw new Error(`${path.basename(bin)} failed:\n${r.stderr.toString().slice(-2000)}`);
  return r.stdout;
}
