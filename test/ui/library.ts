// The throwaway library the UI tests run against, laid out the way ShadowPlay
// lays one out: a folder for each game, with its recordings directly inside
// and its clips in a `clips` folder.
//
//   Hades/
//     Hades 2026.11.21 - 22.10.45.03.DVR.mp4          the newest recording of all; its mic is silent
//   Rocket League/
//     Rocket League 2026.11.20 - 19.30.02.02.DVR.mp4  no clip has been cut from it
//     Rocket League 2026.11.19 - 21.04.11.01.DVR.mp4  "Aerial goal" was cut from it
//     clips/
//       Aerial goal.mp4                               2 s to 5 s of the recording above
//       Old save.mp4                                  cut from a recording that is gone

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import ffmpegPath from "ffmpeg-static";
import ffprobe from "ffprobe-static";
import { exportArgs } from "../../src/shared/ffgraph.ts";

const FFMPEG = ffmpegPath as unknown as string;

export const HADES = "Hades";
export const ROCKET_LEAGUE = "Rocket League";
/** Hades' only recording. Its microphone track is silent, and it is the newest recording in the library. */
export const NO_MIC = "Hades 2026.11.21 - 22.10.45.03.DVR";
/** Rocket League's newer recording. No clip has been cut from it. */
export const UNCUT = "Rocket League 2026.11.20 - 19.30.02.02.DVR";
/** Rocket League's older recording, which `CLIP` was cut from. */
export const CUT = "Rocket League 2026.11.19 - 21.04.11.01.DVR";
/** A clip of `CUT`, holding `CLIP_PART` of it. */
export const CLIP = "Aerial goal";
export const CLIP_PART = { start: 2, end: 5 };
/** A clip whose recording is no longer in the game's folder. */
export const ORPHAN = "Old save";
const GONE = "Rocket League 2026.10.02 - 18.00.07.04.DVR";

/** How long every recording is, in seconds. */
export const SECONDS = 12;
/** The tone the game plays in both ears of every recording, in Hz. */
export const GAME_HZ = 440;
/** The tone the microphone picks up, in the left ear only. */
export const MIC_HZ = 220;

function run(bin: string, args: string[]): Buffer {
  const r = spawnSync(bin, args, { maxBuffer: 1 << 26, windowsHide: true });
  if (r.status !== 0) throw new Error(`${path.basename(bin)} failed:\n${r.stderr.toString().slice(-2000)}`);
  return r.stdout;
}

/**
 * A recording as ShadowPlay saves one: H.264 with no B-frames, a key frame
 * every half second, and two untitled audio tracks, the game first and then
 * the microphone, which is on the left channel only. `mic` is what the
 * microphone hears.
 */
function record(file: string, mic: string): void {
  // oxfmt-ignore
  run(FFMPEG, [
    "-v", "error", "-y",
    "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=60",
    "-f", "lavfi", "-i", `sine=frequency=${GAME_HZ}:sample_rate=48000`,
    "-f", "lavfi", "-i", mic,
    "-filter_complex", "[1]pan=stereo|c0=c0|c1=c0[game];[2]pan=stereo|c0=c0|c1=0*c0[mic]",
    "-map", "0:v", "-map", "[game]", "-map", "[mic]",
    "-t", String(SECONDS),
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-g", "30", "-bf", "0",
    "-c:a", "aac",
    file,
  ]);
}

/** A clip as the app exports one, with the tags that say where it came from. */
function cut(recording: string, file: string, source: string, part: { start: number; end: number }): void {
  const track = { channels: 2, gain: 1 };
  run(
    FFMPEG,
    exportArgs({
      input: recording,
      output: file,
      start: part.start,
      duration: part.end - part.start,
      encoder: "x264",
      source: `${source}.mp4`,
      tracks: [
        { ...track, mono: false },
        { ...track, mono: true },
      ],
    }),
  );
}

/** The videos the library's files are copies of. They take a second or two to make, so they are made once. */
export interface Media {
  recording: string;
  noMic: string;
  clip: string;
  orphan: string;
}

export function makeMedia(dir: string): Media {
  const media: Media = {
    recording: path.join(dir, "recording.mp4"),
    noMic: path.join(dir, "no-mic.mp4"),
    clip: path.join(dir, "clip.mp4"),
    orphan: path.join(dir, "orphan.mp4"),
  };
  record(media.recording, `sine=frequency=${MIC_HZ}:sample_rate=48000`);
  record(media.noMic, "anullsrc=channel_layout=mono:sample_rate=48000");
  cut(media.recording, media.clip, CUT, CLIP_PART);
  cut(media.recording, media.orphan, GONE, { start: 4, end: 6 });
  return media;
}

/** Where each file goes, what it is a copy of, and when it was saved. A clip is dated as its recording is. */
const FILES: { to: string[]; from: keyof Media; saved: string }[] = [
  { to: [HADES, `${NO_MIC}.mp4`], from: "noMic", saved: "2026-11-21T22:10:45" },
  { to: [ROCKET_LEAGUE, `${UNCUT}.mp4`], from: "recording", saved: "2026-11-20T19:30:02" },
  { to: [ROCKET_LEAGUE, `${CUT}.mp4`], from: "recording", saved: "2026-11-19T21:04:11" },
  { to: [ROCKET_LEAGUE, "clips", `${CLIP}.mp4`], from: "clip", saved: "2026-11-19T21:04:11" },
  { to: [ROCKET_LEAGUE, "clips", `${ORPHAN}.mp4`], from: "orphan", saved: "2026-10-02T18:00:07" },
];

export interface Library {
  /** The clips folder. */
  root: string;
  /** The path of a recording, from its game and its name. */
  recording: (game: string, name: string) => string;
  /** The path of a clip, from its game and its name. */
  clip: (game: string, name: string) => string;
}

/** Writes the library into `root`. */
export function layOut(media: Media, root: string): Library {
  for (const { to, from, saved } of FILES) {
    const file = path.join(root, ...to);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.copyFileSync(media[from], file);
    const when = new Date(saved);
    fs.utimesSync(file, when, when);
  }
  return {
    root,
    recording: (game, name) => path.join(root, game, `${name}.mp4`),
    clip: (game, name) => path.join(root, game, "clips", `${name}.mp4`),
  };
}

/** Makes `to` hold `from` played `times` over. Nothing is encoded again, so it is quick. */
export function repeat(from: string, to: string, times: number): void {
  // oxfmt-ignore
  run(FFMPEG, [
    "-v", "error", "-y",
    "-stream_loop", String(times - 1), "-i", from,
    "-map", "0", "-c", "copy",
    to,
  ]);
}

/** What a video file says about itself. */
export interface Probed {
  /** Its length in seconds. */
  duration: number;
  /** The kind of each of its streams, in order. */
  streams: string[];
  tags: Record<string, string>;
}

export function probe(file: string): Probed {
  // oxfmt-ignore
  const out = run(ffprobe.path, [
    "-v", "error",
    "-show_entries", "format=duration:format_tags:stream=codec_type",
    "-of", "json",
    file,
  ]).toString();
  const { format, streams } = JSON.parse(out) as {
    format: { duration: string; tags?: Record<string, string> };
    streams: { codec_type: string }[];
  };
  return { duration: Number(format.duration), streams: streams.map((s) => s.codec_type), tags: format.tags ?? {} };
}

const RATE = 48000;

/**
 * How loud a tone is in each ear of one of a file's audio tracks, in dB. The
 * half second at each end is left out, where an encoder is still settling.
 */
export function toneLevel(file: string, track: number, hz: number): { left: number; right: number } {
  // oxfmt-ignore
  const pcm = run(FFMPEG, [
    "-v", "error",
    "-i", file,
    "-map", `0:a:${track}`,
    "-f", "f32le", "-ac", "2", "-ar", String(RATE),
    "pipe:1",
  ]);
  // Copied, because a Buffer's bytes need not start on a 4-byte boundary.
  const samples = new Float32Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + (pcm.byteLength & ~3)));
  const from = RATE / 2;
  // A whole number of seconds, over which the two tones do not show up in each other's measure.
  const frames = Math.floor(((samples.length >> 1) - RATE) / RATE) * RATE;
  if (frames <= 0) throw new Error(`${path.basename(file)} is too short to measure`);
  const ear = (channel: number): number => {
    let sin = 0;
    let cos = 0;
    for (let i = 0; i < frames; i++) {
      const sample = samples[2 * (from + i) + channel]!;
      const phase = (2 * Math.PI * hz * i) / RATE;
      sin += sample * Math.sin(phase);
      cos += sample * Math.cos(phase);
    }
    return 20 * Math.log10((2 * Math.hypot(sin, cos)) / frames + 1e-10);
  };
  return { left: ear(0), right: ear(1) };
}
