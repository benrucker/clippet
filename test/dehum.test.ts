// The Dehum filter: what it takes out and what it leaves, and that the export's
// is the preview's. docs/editor.md, "Audio", and docs/audio-levels.md.

import assert from "node:assert/strict";
import { test } from "node:test";
import { coefficients, coldState, DEHUM, filterTrack } from "../src/shared/dehum.ts";
import { exportArgs, pcmArgs } from "../src/shared/ffgraph.ts";
import { SAMPLE_RATE } from "../src/shared/mix.ts";
import { CAPTURE, stampsOf } from "./capture.ts";
import { FFMPEG, floats, run } from "./ffmpeg.ts";

/** The capture's microphone track. */
const MIC = 1;
const COEFFS = coefficients(DEHUM);

/** How much louder a steady tone comes out of the filter than it went in, in dB, once the filter has settled. */
function gainAt(hz: number): number {
  const frames = 4 * SAMPLE_RATE;
  const tone = new Float32Array(frames * 2);
  for (let i = 0; i < frames; i++) tone[2 * i] = Math.sin((2 * Math.PI * hz * i) / SAMPLE_RATE);
  const out = new Float32Array(frames * 2);
  filterTrack(tone, frames, 0, frames, out, 1, 1, COEFFS, coldState(COEFFS));
  let before = 0;
  let after = 0;
  for (let i = frames / 2; i < frames; i++) {
    before += tone[2 * i]! ** 2;
    after += out[2 * i]! ** 2;
  }
  return 10 * Math.log10(after / before + 1e-30);
}

/** Checks that a tone at `hz` comes out more than `db` quieter than it went in. `db` is negative. */
function below(hz: number, db: number): void {
  const gain = gainAt(hz);
  assert.ok(gain < db, `${hz} Hz is at ${gain.toFixed(1)} dB`);
}

test("the hum goes: 60 Hz and 120 Hz, and the mains a little off its mark", () => {
  below(60, -80);
  below(120, -80);
  // The mains wanders by a few hundredths of a hertz, and a recording's clock is never exact.
  for (const hz of [59.95, 60.05, 119.95, 120.05]) below(hz, -30);
});

test("the rumble below the hum is turned down", () => {
  below(40, -14);
  below(30, -20);
});

test("a voice is left: 1 dB at most from 75 Hz up, outside the notch at 120 Hz", () => {
  for (const hz of [75, 80, 85, 100, 110, 115, 125, 130, 150, 200, 440, 1000, 4000, 12000]) {
    const gain = gainAt(hz);
    assert.ok(gain <= 0.01 && gain >= -1.01, `${hz} Hz is at ${gain.toFixed(2)} dB`);
  }
  // From 150 Hz up it is not touched at all.
  for (const hz of [150, 220, 1000]) {
    const gain = gainAt(hz);
    assert.ok(gain > -0.05, `${hz} Hz is at ${gain.toFixed(2)} dB`);
  }
});

test("filtered block by block, a track comes out as it does filtered in one go", () => {
  const frames = 4000;
  const noise = Float32Array.from({ length: frames * 2 }, (_, i) => Math.sin(i * 12.9898) * 0.3);
  const whole = new Float32Array(frames * 2);
  filterTrack(noise, frames, 0, frames, whole, 1, 1, COEFFS, coldState(COEFFS));
  const state = coldState(COEFFS);
  const block = new Float32Array(256);
  for (let at = 0; at < frames; at += 128) {
    filterTrack(noise, frames, at, 128, block, 1, 1, COEFFS, state);
    const count = Math.min(128, frames - at);
    assert.deepEqual(block.subarray(0, count * 2), whole.subarray(at * 2, (at + count) * 2), `the block at ${at}`);
    // Past the end of the track there is nothing, so nothing comes out.
    assert.ok(
      block.subarray(count * 2).every((sample) => sample === 0),
      `past the end, at ${at}`,
    );
  }
});

test("switched in or out, the filter comes or goes across one block", () => {
  const frames = 128;
  const tone = Float32Array.from({ length: frames * 2 }, (_, i) => Math.sin(i * 0.05) * 0.5);
  const filtered = new Float32Array(frames * 2);
  filterTrack(tone, frames, 0, frames, filtered, 1, 1, COEFFS, coldState(COEFFS));
  const coming = new Float32Array(frames * 2);
  filterTrack(tone, frames, 0, frames, coming, 0, 1, COEFFS, coldState(COEFFS));
  // It ends on the filtered sound, and halfway there it is halfway between the two.
  assert.equal(coming[2 * 127], filtered[2 * 127]);
  const half = (tone[2 * 63]! + filtered[2 * 63]!) / 2;
  assert.ok(Math.abs(coming[2 * 63]! - half) < 1e-6);
  // Out of the filter altogether, the track is as it was recorded.
  const dry = new Float32Array(frames * 2);
  filterTrack(tone, frames, 0, frames, dry, 0, 0, COEFFS, coldState(COEFFS));
  assert.deepEqual(dry, tone);
});

/**
 * The microphone as the preview plays it from `start` seconds in, through the
 * filter: run from cold over what leads up to there, as the worklet runs it.
 */
function previewed(whole: Float32Array, start: number, seconds: number): Float32Array {
  const frame = Math.round(start * SAMPLE_RATE);
  const frames = Math.round(seconds * SAMPLE_RATE);
  const state = coldState(COEFFS);
  filterTrack(whole, whole.length / 2, frame - DEHUM.lead, DEHUM.lead, null, 1, 1, COEFFS, state);
  const out = new Float32Array(frames * 2);
  filterTrack(whole, whole.length / 2, frame, frames, out, 1, 1, COEFFS, state);
  return out;
}

/**
 * The microphone as an export mixes it from `start` seconds in, through the
 * filter: the export's own inputs and filter graph, read before the encoder,
 * which would change every sample a little.
 */
function exported(start: number, seconds: number, stamps: (Float64Array | null)[] | undefined): Float32Array {
  const args = exportArgs({
    input: CAPTURE,
    output: "unused.mp4",
    start,
    duration: seconds,
    encoder: "x264",
    source: "deadlock.mp4",
    stamps,
    tracks: [
      { channels: 2, gain: 0, mono: false },
      { channels: 2, gain: 1, mono: false, filter: DEHUM },
    ],
  });
  const graph = args.indexOf("-filter_complex");
  return floats(run(FFMPEG, [...args.slice(0, graph + 2), "-map", "[mix]", "-f", "f32le", "pipe:1"]));
}

test("an export filters the microphone to the samples the preview plays", async () => {
  const stamps = await stampsOf(CAPTURE);
  const whole = floats(run(FFMPEG, pcmArgs(CAPTURE, MIC, 2)));
  // From the start, from too near it for the filter's whole lead, and from well in. Then without the stamps.
  const cases: [start: number, stamps: (Float64Array | null)[] | undefined][] = [
    [0, stamps],
    [0.1, stamps],
    [13.3, stamps],
    [48.5, stamps],
    [13.3, undefined],
  ];
  for (const [start, known] of cases) {
    const preview = previewed(whole, start, 2);
    const mix = exported(start, 2, known);
    assert.equal(mix.length, preview.length, `from ${start} s: length`);
    let worst = 0;
    for (let i = 0; i < preview.length; i++) worst = Math.max(worst, Math.abs(mix[i]! - preview[i]!));
    // Both are rounded to 32 bits on the way out, which is all that can differ: a sample in the last place or two.
    assert.ok(worst < 1e-6, `from ${start} s${known ? "" : ", without stamps"}: out by ${worst}`);
  }
});
