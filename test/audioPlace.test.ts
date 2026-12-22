// Where a track's audio sits in time: that the preview, whether it holds a
// track whole or streams it from partway in, and the export all put each sample
// of each track at the same moment. docs/audio-levels.md.
//
// The whole track, decoded from the start of the recording, is what the others
// are held against. They are checked on the real capture, whose packets are
// stamped unevenly and differently for each track, and on a clip made here
// whose stamps jump far enough to move a track.

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { audioStart, exportArgs, pcmArgs } from "../src/shared/ffgraph.ts";
import { SAMPLE_RATE } from "../src/shared/mix.ts";
import { readAudioStamps } from "../src/shared/mp4box.ts";
import { FFMPEG, run } from "./ffmpeg.ts";

const CAPTURE = join(import.meta.dirname, "..", "scripts", "fixtures", "deadlock.mp4");
/** The capture's tracks: the game, then the mic. */
const TRACKS = [0, 1];
/** How many samples a packet of AAC holds. */
const PACKET = 1024;

const work = mkdtempSync(join(tmpdir(), "clippet-place-"));
after(() => rmSync(work, { recursive: true, force: true }));

/** When the packets of each of a file's audio tracks are stamped, read as the app reads them. */
function stampsOf(file: string): Promise<(Float64Array | null)[]> {
  const bytes = new Uint8Array(readFileSync(file));
  return readAudioStamps((from, length) => Promise.resolve(bytes.slice(from, from + length)));
}

/** A track as the preview decodes it: interleaved stereo. With `start`, from that many seconds in. */
function decode(file: string, track: number, start = 0, stamps?: Float64Array | null): Float32Array {
  const out = run(FFMPEG, pcmArgs(file, track, 2, start, stamps));
  return new Float32Array(out.buffer.slice(out.byteOffset, out.byteOffset + (out.byteLength & ~3)));
}

/**
 * How many of the samples of `part` differ from those `whole` has from
 * `start` seconds on. `part` is to run to the end of it.
 */
function differing(part: Float32Array, whole: Float32Array, start: number): number {
  const frame = Math.round(start * SAMPLE_RATE);
  assert.equal(part.length, whole.length - 2 * frame, "length");
  let wrong = 0;
  for (let i = 0; i < part.length; i++) if (part[i] !== whole[2 * frame + i]) wrong++;
  return wrong;
}

/** Stamps of packets that follow one another exactly, as a clean encode has them. */
const even = (packets: number): Float64Array => Float64Array.from({ length: packets }, (_, p) => p * PACKET);

test("without stamps, a track is decoded from the start of the recording and cut by count", () => {
  assert.deepEqual(audioStart(null, 48000), { seek: null, origin: 0, skip: 48000 });
  assert.deepEqual(audioStart(undefined, 0), { seek: null, origin: 0, skip: 0 });
});

test("a decode begins two packets or more before the sample wanted, in the middle of a packet", () => {
  // Packet 44 begins at 45056. The seek is 511 samples into it, as far as can be from both of its ends.
  assert.deepEqual(audioStart(even(100), 48000), { seek: 45567, origin: 0, skip: 2433 });
});

test("too near the start for that, a track is decoded from the start", () => {
  assert.deepEqual(audioStart(even(100), 2 * PACKET - 1), { seek: null, origin: 0, skip: 2 * PACKET - 1 });
  // The first packet is reached without a seek.
  assert.deepEqual(audioStart(even(100), 2 * PACKET), { seek: null, origin: 0, skip: 2 * PACKET });
  // The second is the first a seek can begin on.
  assert.deepEqual(audioStart(even(100), 3 * PACKET), { seek: 1535, origin: 0, skip: 1537 });
});

test("a stamp that is early or late by less than a tenth of a second does not move the track", () => {
  // Every stamp after the first is 10 ms late, as the game's are on the real capture.
  const late = even(100).map((stamp, p) => (p > 0 ? stamp + 480 : stamp));
  const at = audioStart(late, 48000);
  // ffmpeg is sent to where the packet is stamped, and told that its audio belongs 480 samples earlier.
  assert.deepEqual(at, { seek: 46047, origin: -480, skip: 2433 });
});

test("a decode never begins where ffmpeg would cut into two packets", () => {
  // The mic's stamps on the real capture step like this, where every packet holds 1024 samples.
  const steps = [1264, 1264, 544];
  const stamps = Float64Array.from({ length: 300 }, (_, p) => {
    const rounds = Math.floor(p / 3);
    return rounds * 3072 + steps.slice(0, p % 3).reduce((sum, step) => sum + step, 0);
  });
  for (let frame = 3 * PACKET; frame < 250 * PACKET; frame += 997) {
    const { seek, origin, skip } = audioStart(stamps, frame);
    assert.ok(seek !== null, `a seek for ${frame}`);
    // ffmpeg leaves out a packet stamped to end by the seek, and cuts the start off any other stamped before it.
    const cut = [...stamps].flatMap((stamp, p) => (stamp < seek && stamp + PACKET > seek ? [p] : []));
    assert.ok(cut.length <= 1, `at ${frame}, the seek cuts into packets ${cut.join(" and ")}`);
    // The first sample out is the one the count puts there, and the one wanted comes after a packet to warm up on.
    const first = stamps.findIndex((stamp) => stamp + PACKET > seek);
    const firstFrame = first * PACKET + Math.max(0, seek - (stamps[first] ?? 0));
    assert.equal(seek + origin, firstFrame, `at ${frame}, where the first sample out sits`);
    assert.equal(firstFrame + skip, frame, `at ${frame}, the sample wanted`);
    assert.ok(skip >= PACKET, `at ${frame}, a packet to warm up on`);
  }
});

test("a stamp more than a tenth of a second late moves the track onto it, and the count goes on from there", () => {
  // A second is missing before packet 50.
  const stamps = even(100).map((stamp, p) => (p >= 50 ? stamp + SAMPLE_RATE : stamp));
  // Wanted after the gap: packet 63 begins at its stamp, 112512.
  assert.deepEqual(audioStart(stamps, 115000), { seek: 113023, origin: 0, skip: 1977 });
  // Wanted in the gap: the decode begins before it, and the silence is counted with the rest.
  assert.deepEqual(audioStart(stamps, 75200), { seek: 50687, origin: 0, skip: 24513 });
});

test("the real capture's tracks are read as stamped unevenly, each its own way", async () => {
  const stamps = await stampsOf(CAPTURE);
  assert.equal(stamps.length, TRACKS.length);
  for (const track of TRACKS) {
    const read = stamps[track];
    assert.ok(read, `track ${track} has stamps`);
    // Every packet decodes to 1024 samples, whatever its stamp.
    assert.equal(decode(CAPTURE, track).length / 2, read.length * PACKET, `track ${track}'s length`);
    const off = [...read].map((stamp, p) => stamp - p * PACKET);
    assert.ok(Math.max(...off) - Math.min(...off) > 200, `track ${track}'s stamps wander from the count`);
  }
});

test("a track streamed from partway in is, sample for sample, what the whole track has there", async () => {
  const stamps = await stampsOf(CAPTURE);
  for (const track of TRACKS) {
    const whole = decode(CAPTURE, track);
    for (const start of [1, 13, 18, 48]) {
      const part = decode(CAPTURE, track, start, stamps[track]);
      assert.equal(differing(part, whole, start), 0, `track ${track} from ${start} s`);
    }
  }
});

test("a track streamed without its stamps is the same, decoded from the start", () => {
  const whole = decode(CAPTURE, 1);
  assert.equal(differing(decode(CAPTURE, 1, 48), whole, 48), 0);
});

/**
 * How many samples later `heard` plays what `whole` has at `frame`, going by
 * the left channel over one second. The furthest it looks is 50 ms either way.
 */
function lag(heard: Float32Array, whole: Float32Array, frame: number): number {
  const REACH = SAMPLE_RATE / 20;
  let best = -Infinity;
  let bestAt = 0;
  for (let by = -REACH; by <= REACH; by++) {
    let sum = 0;
    for (let i = REACH; i < REACH + SAMPLE_RATE; i++) sum += heard[2 * (i + by)]! * whole[2 * (frame + i)]!;
    if (sum > best) {
      best = sum;
      bestAt = by;
    }
  }
  return bestAt;
}

test("an export has each track where the preview plays it", async () => {
  const stamps = await stampsOf(CAPTURE);
  // Starts that are not at 0, where the two tracks' stamps are out by different amounts.
  // Cut by the stamps, the game would be 462 and 437 samples early here, and the mic 157 early and 123 late.
  for (const start of [13.3, 48.5]) {
    for (const track of TRACKS) {
      const file = join(work, `export-${start}-${track}.mp4`);
      run(
        FFMPEG,
        exportArgs({
          input: CAPTURE,
          output: file,
          start,
          duration: 2,
          encoder: "x264",
          source: "deadlock.mp4",
          stamps,
          // One track at a time, so that what is measured is that track.
          tracks: TRACKS.map((t) => ({ channels: 2, gain: t === track ? 1 : 0, mono: false })),
        }),
      );
      // The encoder changes every sample a little and moves none, so the export lines up with the preview exactly.
      assert.equal(
        lag(decode(file, 0), decode(CAPTURE, track), Math.round(start * SAMPLE_RATE)),
        0,
        `track ${track} from ${start} s`,
      );
    }
  }
});

/**
 * Ten seconds of noise in packets that follow one another exactly, then stamped
 * as `stamp` says: an expression that gives a packet's stamp from its number, N.
 *
 * ffmpeg's encoder would describe some of the noise only as noise, which its
 * decoder then makes up, differently after every seek. It is told not to, so
 * that the same packets always decode to the same samples, as a capture's do.
 */
function stamped(name: string, stamp: string): string {
  const clean = join(work, `clean-${name}`);
  const file = join(work, name);
  // oxfmt-ignore
  run(FFMPEG, [
    "-v", "error", "-y",
    "-f", "lavfi", "-i", "anoisesrc=c=pink:a=0.3:seed=7:r=48000:d=10",
    "-ac", "2", "-c:a", "aac", "-aac_pns", "0",
    clean,
  ]);
  // oxfmt-ignore
  run(FFMPEG, [
    "-v", "error", "-y",
    "-i", clean,
    "-c", "copy",
    // A comma would end the filter, so each one in the expression is escaped.
    "-bsf:a", `setts=ts=${stamp.replaceAll(",", "\\,")}`,
    file,
  ]);
  return file;
}

test("a track with a second missing is streamed the same from before the gap, inside it and after it", async () => {
  const file = stamped("gap.mp4", `N*${PACKET}+${SAMPLE_RATE}*gte(N,200)`);
  const [stamps] = await stampsOf(file);
  assert.ok(stamps, "the clip has stamps");
  const whole = decode(file, 0);
  // The whole track has the second of silence, where the gap is.
  assert.equal(whole.length / 2, stamps.length * PACKET + SAMPLE_RATE);
  const gap = 200 * PACKET;
  assert.ok(whole.subarray(2 * gap, 2 * (gap + SAMPLE_RATE)).every((sample) => sample === 0));
  // The gap is from 4.27 s to 5.27 s.
  for (const start of [3, 4, 5, 6, 9]) {
    assert.equal(differing(decode(file, 0, start, stamps), whole, start), 0, `from ${start} s`);
  }
});

test("a track whose stamps fall behind its audio is streamed the same from before the overlap, inside it and after it", async () => {
  // Packets 100 to 139 are stamped half a packet apart, which leaves the stamps 427 ms behind the count.
  const file = stamped("overlap.mp4", `N*${PACKET}-${PACKET / 2}*clip(N-100,0,40)`);
  const [stamps] = await stampsOf(file);
  assert.ok(stamps, "the clip has stamps");
  const whole = decode(file, 0);
  // The whole track is shorter by what was dropped: at least all but a tenth of a second of the overlap.
  const dropped = stamps.length * PACKET - whole.length / 2;
  assert.ok(dropped > 40 * (PACKET / 2) - SAMPLE_RATE / 10 && dropped <= 40 * (PACKET / 2), `dropped ${dropped}`);
  // The stamps fall behind from 2.13 s on, for 40 packets.
  for (const start of [2, 2.2, 2.4, 2.6, 3, 8]) {
    assert.equal(differing(decode(file, 0, start, stamps), whole, start), 0, `from ${start} s`);
  }
});
