// The audio math shared by the live preview (inside the AudioWorklet) and the
// level validation script. Keep this file free of imports: `mixTrack` is
// stringified into the worklet, so it must be entirely self-contained.

export const SAMPLE_RATE = 48000;
export const MIN_DB = -60;
export const MAX_DB = 12;

export function dbToGain(db: number): number {
  return db <= MIN_DB ? 0 : Math.pow(10, db / 20);
}

/**
 * Mix `count` frames of one interleaved stereo s16 track into outL/outR.
 *
 * Gain ramps linearly g0 -> g1 and the mono blend m0 -> m1 (0 = stereo,
 * 1 = both channels carry the average of L and R) across the block, so fader
 * moves land within one render quantum without zipper noise. Post-fader peaks
 * are accumulated into peaks[pi] (left) and peaks[pi + 1] (right).
 */
export function mixTrack(
  pcm: Int16Array,
  loadedFrames: number,
  frame: number,
  count: number,
  outL: Float32Array,
  outR: Float32Array,
  g0: number,
  g1: number,
  m0: number,
  m1: number,
  peaks: Float32Array,
  pi: number,
): void {
  if (g0 === 0 && g1 === 0) return;
  let i = frame < 0 ? -frame : 0;
  const end = Math.min(count, loadedFrames - frame);
  const dg = (g1 - g0) / count;
  const dm = (m1 - m0) / count;
  let pl = peaks[pi];
  let pr = peaks[pi + 1];
  for (; i < end; i++) {
    const g = g0 + dg * (i + 1);
    const m = m0 + dm * (i + 1);
    const j = (frame + i) * 2;
    let l = pcm[j] / 32768;
    let r = pcm[j + 1] / 32768;
    const mid = 0.5 * (l + r);
    l = (l + (mid - l) * m) * g;
    r = (r + (mid - r) * m) * g;
    outL[i] += l;
    outR[i] += r;
    const al = l < 0 ? -l : l;
    const ar = r < 0 ? -r : r;
    if (al > pl) pl = al;
    if (ar > pr) pr = ar;
  }
  peaks[pi] = pl;
  peaks[pi + 1] = pr;
}
