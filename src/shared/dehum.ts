// The Dehum filter: what the toggle on the microphone's strip switches in.
//
// A microphone picks the mains up as a steady tone at 60 Hz, and more quietly
// at multiples of it. On a real capture that tone was nearly the whole of the
// mic's noise floor: 60 Hz at -44 dBFS, 120 Hz at -56, rumble under 40 Hz at
// -52, and everything else together below -60. A deep voice reaches down to
// about 75 Hz, and no highpass fits between that and 60 Hz: one steep enough
// to take out the hum and leave the voice would ring for seconds. So the hum
// is notched out, and the highpass is only there for the rumble:
//
//   - a fourth-order Butterworth highpass at 60 Hz, as two sections
//   - a notch at 60 Hz, 7.5 Hz wide
//   - a notch at 120 Hz, 4 Hz wide, which is too narrow to hear on a voice
//
// From 75 Hz up, outside the second notch, it takes off 1 dB or less.
//
// The preview runs `filterTrack` and the export runs ffmpeg's `biquad`, both on
// the numbers below and both in double precision, so the two come out the same.
//
// Keep this file free of imports: `filterTrack` is stringified into the
// worklet, so it must be entirely self-contained.

/** The rate everything is mixed at. Must equal SAMPLE_RATE in mix.ts, which this file cannot import. */
const RATE = 48000;

/** A second-order section: b0, b1, b2, a1 and a2, where a0 is 1. */
export type Biquad = readonly [b0: number, b1: number, b2: number, a1: number, a2: number];

export interface Filter {
  /** Its sections, which the sound goes through one after another. */
  sections: readonly Biquad[];
  /**
   * How many samples it is run over before the first one that is heard. A
   * filter that starts cold rings for a moment, so playback and an export both
   * start it this far back.
   */
  lead: number;
}

// The sections are the usual ones for audio, from Robert Bristow-Johnson's "Audio EQ Cookbook".

/** A section at `hz`, as sharp as `q`. What kind it is lies in `b`, which gives b0, b1 and b2 from the cosine of the frequency. */
function section(hz: number, q: number, b: (cos: number) => [number, number, number]): Biquad {
  const w = (2 * Math.PI * hz) / RATE;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  const [b0, b1, b2] = b(cos);
  return [b0 / a0, b1 / a0, b2 / a0, (-2 * cos) / a0, (1 - alpha) / a0];
}

const highpass = (hz: number, q: number): Biquad => section(hz, q, (cos) => [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2]);
const notch = (hz: number, q: number): Biquad => section(hz, q, (cos) => [1, -2 * cos, 1]);

export const DEHUM: Filter = {
  sections: [
    // The two halves of a fourth-order Butterworth.
    highpass(60, 1 / (2 * Math.cos(Math.PI / 8))),
    highpass(60, 1 / (2 * Math.cos((3 * Math.PI) / 8))),
    notch(60, 8),
    notch(120, 30),
  ],
  // A quarter of a second. The slowest section, the notch at 120 Hz, dies away by a factor of 20 in that time.
  lead: RATE / 4,
};

/** A filter's sections end to end, five numbers each, as `filterTrack` takes them. */
export const coefficients = (filter: Filter): Float64Array => Float64Array.from(filter.sections.flat());

/** What `filterTrack` carries from one call to the next for a filter of `coeffs`: four numbers a section, all zero when cold. */
export const coldState = (coeffs: Float64Array): Float64Array => new Float64Array((coeffs.length / 5) * 4);

/**
 * Filter `count` frames of one interleaved stereo float track, from `frame` on,
 * into `out`, which is interleaved stereo too and starts at `frame`. A frame
 * the track does not have comes out silent.
 *
 * The blend goes linearly w0 -> w1 across the block (0 = as recorded,
 * 1 = filtered), so switching the filter in or out lands within one render
 * quantum without a click.
 *
 * `state` is the filter's memory. It is left as the next frame needs it, so
 * blocks that follow one another filter as one. With `out` null nothing is
 * written, which is how a cold filter is run up to where playback starts.
 */
export function filterTrack(
  pcm: Float32Array,
  loadedFrames: number,
  frame: number,
  count: number,
  out: Float32Array | null,
  w0: number,
  w1: number,
  coeffs: Float64Array,
  state: Float64Array,
): void {
  const start = frame < 0 ? -frame : 0;
  const end = Math.min(count, loadedFrames - frame);
  const dw = (w1 - w0) / count;
  const sections = coeffs.length / 5;
  if (out) out.fill(0, 0, count * 2);
  for (let i = start; i < end; i++) {
    const j = (frame + i) * 2;
    const dryL = pcm[j]!;
    const dryR = pcm[j + 1]!;
    let l: number = dryL;
    let r: number = dryR;
    // Each section in transposed direct form II, which keeps two numbers per channel.
    for (let s = 0; s < sections; s++) {
      const c = s * 5;
      const z = s * 4;
      const b0 = coeffs[c]!;
      const b1 = coeffs[c + 1]!;
      const b2 = coeffs[c + 2]!;
      const a1 = coeffs[c + 3]!;
      const a2 = coeffs[c + 4]!;
      const yl = b0 * l + state[z]!;
      state[z] = b1 * l - a1 * yl + state[z + 1]!;
      state[z + 1] = b2 * l - a2 * yl;
      l = yl;
      const yr = b0 * r + state[z + 2]!;
      state[z + 2] = b1 * r - a1 * yr + state[z + 3]!;
      state[z + 3] = b2 * r - a2 * yr;
      r = yr;
    }
    if (out) {
      const w = w0 + dw * (i + 1);
      out[2 * i] = dryL + (l - dryL) * w;
      out[2 * i + 1] = dryR + (r - dryR) * w;
    }
  }
}
