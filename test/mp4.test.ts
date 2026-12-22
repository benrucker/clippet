// The mp4 reader against ffprobe, which is what the app trusts everywhere else.
//
// The clips it is checked on are made here, laid out the way ShadowPlay lays a
// recording out: H.264 with no B-frames, audio stored between the video's
// frames, and the `moov` box last. The real 1440p capture is checked too on a
// machine that has it. See scripts/validate-levels.ts for the fixtures.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { readFrameTable, type FrameTable } from "../src/renderer/src/lib/mp4.ts";

const require = createRequire(import.meta.url);
const FFMPEG = require("ffmpeg-static") as string;
const FFPROBE = (require("ffprobe-static") as { path: string }).path;
const FIXTURES = join(import.meta.dirname, "..", "scripts", "fixtures");

const work = mkdtempSync(join(tmpdir(), "clippet-mp4-"));
after(() => rmSync(work, { recursive: true, force: true }));

function run(bin: string, args: string[]): string {
  const r = spawnSync(bin, args, { maxBuffer: 1 << 28, windowsHide: true });
  if (r.status !== 0) throw new Error(`${bin} failed:\n${r.stderr.toString().slice(-2000)}`);
  return r.stdout.toString();
}

const SECONDS = 3;
const FRAMES_A_SECOND = 60;
/** A key frame every half second, as ShadowPlay records. */
const KEY_FRAME_EVERY = 30;

/** A few seconds of moving picture and a tone. `videoArgs` says how the video is encoded. */
function makeClip(name: string, videoArgs: string[]): Uint8Array<ArrayBuffer> {
  const file = join(work, name);
  // oxfmt-ignore
  run(FFMPEG, [
    "-v", "error",
    "-f", "lavfi", "-i", `testsrc2=size=320x180:rate=${FRAMES_A_SECOND}`,
    "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000",
    "-t", String(SECONDS),
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-g", String(KEY_FRAME_EVERY), ...videoArgs,
    "-c:a", "aac",
    "-y", file,
  ]);
  return new Uint8Array(readFileSync(file));
}

/** Reads from bytes in memory the way the worker reads from the file: it fails past the end. */
const readerOf =
  (bytes: Uint8Array<ArrayBuffer>) =>
  (from: number, length: number): Promise<Uint8Array<ArrayBuffer>> =>
    from + length <= bytes.length
      ? Promise.resolve(bytes.slice(from, from + length))
      : Promise.reject(new Error(`Nothing at ${from} + ${length}`));

/** What ffprobe prints about the video, as JSON. `entries` says what to print. */
function ffprobe(file: string, entries: string): unknown {
  // oxfmt-ignore
  const out = run(FFPROBE, [
    "-v", "error",
    "-select_streams", "v:0",
    "-show_entries", entries,
    "-of", "json",
    file,
  ]);
  return JSON.parse(out);
}

interface Packet {
  time: number;
  offset: number;
  size: number;
  key: boolean;
}

/** Every frame of the video, in the order it is stored, as ffprobe sees it. */
function ffprobePackets(file: string): Packet[] {
  const { packets } = ffprobe(file, "packet=pts_time,pos,size,flags") as {
    packets: { pts_time: string; pos: string; size: string; flags: string }[];
  };
  return packets.map((p) => ({
    time: Number(p.pts_time),
    offset: Number(p.pos),
    size: Number(p.size),
    key: p.flags.startsWith("K"),
  }));
}

function ffprobeStream(file: string): { width: number; height: number; level: number } {
  const { streams } = ffprobe(file, "stream=width,height,level") as {
    streams: { width: number; height: number; level: number }[];
  };
  const stream = streams[0];
  assert.ok(stream, "ffprobe found no video");
  return stream;
}

function assertMatchesFfprobe(table: FrameTable | null, file: string): asserts table is FrameTable {
  assert.ok(table, "the reader refused the clip");
  const packets = ffprobePackets(file);
  assert.equal(table.time.length, packets.length, "frame count");
  const keyFrames = new Set(table.keyFrames);
  const wrong = packets.flatMap((packet, frame) => {
    const read = {
      // ffprobe prints times to the microsecond.
      time: Math.round((table.time[frame] ?? NaN) * 1e6) / 1e6,
      offset: table.offset[frame],
      size: table.size[frame],
      key: keyFrames.has(frame),
    };
    return read.time === packet.time &&
      read.offset === packet.offset &&
      read.size === packet.size &&
      read.key === packet.key
      ? []
      : [{ frame, read, packet }];
  });
  assert.deepEqual(wrong.slice(0, 3), [], `${wrong.length} frames differ from ffprobe`);
  assert.deepEqual(
    [...table.keyFrames],
    [...table.keyFrames].sort((a, b) => a - b),
    "key frames are in order",
  );

  const stream = ffprobeStream(file);
  assert.equal(table.width, stream.width);
  assert.equal(table.height, stream.height);
  // `avc1.` and the profile, the constraints and the level, each two hex digits.
  assert.match(table.codec, /^avc1\.[0-9a-f]{6}$/);
  assert.equal(Number.parseInt(table.codec.slice(-2), 16), stream.level, "level");
  assert.ok(table.description.length > 7, "decoder description");
}

/** The place and the whole length of each box that follows another between `from` and `to`. */
function boxesIn(bytes: Uint8Array, from: number, to: number): { type: string; at: number; size: number }[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const found = [];
  for (let at = from; at + 8 <= to;) {
    const size = view.getUint32(at);
    assert.ok(size >= 8, "the test only walks boxes with a short header");
    found.push({ type: new TextDecoder().decode(bytes.subarray(at + 4, at + 8)), at, size });
    at += size;
  }
  return found;
}

const boxIn = (bytes: Uint8Array, parent: { at: number; size: number }, type: string): { at: number; size: number } => {
  const box = boxesIn(bytes, parent.at + 8, parent.at + parent.size).find((b) => b.type === type);
  assert.ok(box, `no ${type} box`);
  return box;
};

// A recording over 4 GB is stored differently in two places, and no test can
// keep a file that long. These give a small clip each difference.

/**
 * The same clip, with the length of its `mdat` box in 64 bits.
 *
 * ffmpeg leaves 8 spare bytes before `mdat` for the longer header, so nothing moves.
 */
function withLongMdat(clip: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  const top = boxesIn(clip, 0, clip.length);
  const mdat = top.find((b) => b.type === "mdat");
  assert.ok(mdat, "no mdat box");
  const spare = top.find((b) => b.at + b.size === mdat.at);
  assert.ok(spare?.type === "free" && spare.size === 8, "expected 8 spare bytes before mdat");

  const out = clip.slice();
  const to = new DataView(out.buffer);
  // A 1 where the length was, the name, then the length.
  to.setUint32(spare.at, 1);
  out.set(new TextEncoder().encode("mdat"), spare.at + 4);
  to.setBigUint64(spare.at + 8, BigInt(mdat.size + 8));
  return out;
}

/**
 * The same clip, with the video's chunk offsets in a `co64` box with 64 bits
 * each, not an `stco` box with 32.
 *
 * `moov` is the last box, so nothing that an offset points at moves.
 */
function withCo64(clip: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  const moov = boxesIn(clip, 0, clip.length).at(-1);
  assert.ok(moov?.type === "moov", "expected moov last");
  const video = boxesIn(clip, moov.at + 8, moov.at + moov.size)
    .filter((b) => b.type === "trak")
    .find((trak) => {
      const hdlr = boxIn(clip, boxIn(clip, trak, "mdia"), "hdlr");
      return new TextDecoder().decode(clip.subarray(hdlr.at + 16, hdlr.at + 20)) === "vide";
    });
  assert.ok(video, "no video track");
  const mdia = boxIn(clip, video, "mdia");
  const minf = boxIn(clip, mdia, "minf");
  const stbl = boxIn(clip, minf, "stbl");
  const stco = boxIn(clip, stbl, "stco");

  const from = new DataView(clip.buffer);
  const chunkCount = from.getUint32(stco.at + 12);
  const grown = 4 * chunkCount;
  const out = new Uint8Array(clip.length + grown);
  out.set(clip.subarray(0, stco.at));
  out.set(clip.subarray(stco.at + stco.size), stco.at + stco.size + grown);
  const to = new DataView(out.buffer);

  // Its length, its name, the version and flags, the count, then the offsets.
  to.setUint32(stco.at, stco.size + grown);
  out.set(new TextEncoder().encode("co64"), stco.at + 4);
  to.setUint32(stco.at + 8, 0);
  to.setUint32(stco.at + 12, chunkCount);
  for (let chunk = 0; chunk < chunkCount; chunk++) {
    to.setBigUint64(stco.at + 16 + 8 * chunk, BigInt(from.getUint32(stco.at + 16 + 4 * chunk)));
  }
  // Every box around it is that much longer.
  for (const box of [stbl, minf, mdia, video, moov]) to.setUint32(box.at, box.size + grown);
  return out;
}

// No B-frames, as ShadowPlay records.
const likeShadowPlay = makeClip("shadowplay.mp4", ["-bf", "0"]);
const readLikeShadowPlay = readFrameTable(readerOf(likeShadowPlay));

test("a clip laid out like a ShadowPlay recording reads the same as ffprobe reads it", async () => {
  const table = await readLikeShadowPlay;
  assertMatchesFfprobe(table, join(work, "shadowplay.mp4"));
  assert.equal(table.time.length, SECONDS * FRAMES_A_SECOND);
  // The encoder may add key frames of its own.
  assert.ok(table.keyFrames.length >= table.time.length / KEY_FRAME_EVERY, "a key frame at least every half second");
});

test("a recording over 4 GB reads the same: its `mdat` box gives its length in 64 bits", async () => {
  assert.deepEqual(await readFrameTable(readerOf(withLongMdat(likeShadowPlay))), await readLikeShadowPlay);
});

test("a recording over 4 GB reads the same: its chunk offsets have 64 bits each", async () => {
  assert.deepEqual(await readFrameTable(readerOf(withCo64(likeShadowPlay))), await readLikeShadowPlay);
});

test("a recording over 4 GB reads the same: both at once", async () => {
  assert.deepEqual(await readFrameTable(readerOf(withLongMdat(withCo64(likeShadowPlay)))), await readLikeShadowPlay);
});

test(
  "the real 1440p recording reads the same as ffprobe reads it",
  {
    skip:
      !existsSync(join(FIXTURES, "just-volleyball-full.mp4")) && "the recording is only on the machine it was added on",
  },
  async () => {
    const file = join(FIXTURES, "just-volleyball-full.mp4");
    assertMatchesFfprobe(await readFrameTable(readerOf(new Uint8Array(readFileSync(file)))), file);
  },
);

test("a video with B-frames is refused, as its frames are not stored in the order they are shown", async () => {
  assert.equal(await readFrameTable(readerOf(makeClip("b-frames.mp4", ["-bf", "2"]))), null);
});

test("a recording cut short fails, as its `moov` box is gone", async () => {
  const cut = likeShadowPlay.slice(0, Math.floor(likeShadowPlay.length * 0.6));
  await assert.rejects(readFrameTable(readerOf(cut)));
});

test("a file that is not an mp4 is refused", async () => {
  assert.equal(await readFrameTable(readerOf(new Uint8Array(4096))), null);
});
