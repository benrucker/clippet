// Checks the spec's validation rule: the level of every individual track in an
// export must be within 0.1 dB of what the preview plays. Clipping is left out;
// see CLIP_LEVEL below.
//
//   node scripts/validate-levels.ts [encoder]      (encoder defaults to x264)
//
// "Preview" here is the real preview signal path: the same ffmpeg decode the
// app streams into the AudioWorklet, pushed through the same filterTrack() and
// mixTrack() kernels the worklet runs. "Export" is the real export command
// line, decoded back.
//
// Two clips are checked: a synthetic one (noise and a tone, generated here) and
// a real capture, scripts/fixtures/deadlock.mp4. The fixture is a 60 s
// ShadowPlay clip with its two audio tracks (game, mic) stream-copied from the
// original and the video scaled down to 640x360 to keep it small. The untouched
// 1440p original sits next to it as deadlock-full.mp4 for performance tests;
// at 293 MB it is too big for git, so it is ignored and local only.

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { coefficients, coldState, DEHUM, filterTrack } from "../src/shared/dehum.ts";
import { exportArgs, pcmArgs, type EncoderId } from "../src/shared/ffgraph.ts";
import { dbToGain, mixTrack, MIN_DB, SAMPLE_RATE } from "../src/shared/mix.ts";
import { readAudioStamps } from "../src/shared/mp4box.ts";

const require = createRequire(import.meta.url);
const FFMPEG = require("ffmpeg-static") as string;
const encoder = (process.argv[2] ?? "x264") as EncoderId;
const TOLERANCE_DB = 0.1;

function ffmpeg(args: string[]): Buffer {
  const r = spawnSync(FFMPEG, args, { maxBuffer: 1 << 30, windowsHide: true });
  if (r.status !== 0) throw new Error(`ffmpeg failed:\n${r.stderr.toString().slice(-2000)}`);
  return r.stdout;
}

function decode(file: string, track: number, channels: number): Float32Array {
  const buf = ffmpeg(pcmArgs(file, track, channels));
  // Copied, because a Buffer's bytes need not start on a 4-byte boundary.
  return new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + (buf.byteLength & ~3)));
}

/** When the packets of each of a clip's audio tracks are stamped, which the app reads before it exports. */
function stampsOf(file: string): Promise<(Float64Array | null)[]> {
  const bytes = new Uint8Array(readFileSync(file));
  return readAudioStamps((from, length) => Promise.resolve(bytes.slice(from, from + length)));
}

// Clipping is left out of the comparison.
//
// The rule being checked is that the export sounds as loud as the preview. That
// cannot hold where the mix clips, and it does not need to: the export is free
// to deal with clipping its own way. ffmpeg's AAC encoder does, by turning a
// frame down whenever it peaks above 95% of full scale (-0.45 dB), which shows
// up as the export reading up to about 1 dB low for those few milliseconds.
// Measured on a real capture's mic, a loud stretch came out 0.41 dB quiet once
// its peak passed that level, and matched the preview below it.
//
// So samples are skipped where the previewed mix reaches 95% of full scale,
// along with CLIP_GUARD samples either side. The preview decodes to float, as
// the export does, so its mix is the very signal the encoder is handed,
// including any peaks a recording carries above full scale. An AAC frame's
// window spans 2048 samples, so the guard covers every frame the encoder
// turned down; a wider one changes nothing. Everything else must still match
// within the tolerance.
const CLIP_LEVEL = 0.95;
const CLIP_GUARD = 2048;

/** RMS in dB over the first `n` samples, skipping those flagged in `skip`. */
function rmsDb(x: Float32Array, n: number, skip: Uint8Array): number {
  let s = 0;
  let kept = 0;
  for (let i = 0; i < n; i++) {
    if (skip[i]) continue;
    const v = x[i]!;
    s += v * v;
    kept++;
  }
  if (!kept) throw new Error("every sample is clipping; nothing left to compare");
  return 10 * Math.log10(s / kept + 1e-20);
}

interface Setting {
  db: number;
  mono: boolean;
  dehum: boolean;
}
interface Source {
  name: string;
  channels: number;
}
interface Case {
  label: string;
  start: number;
  end: number;
  settings: Setting[];
}
interface Clip {
  name: string;
  file: () => string;
  sources: Source[];
  cases: Case[];
}

const COEFFS = coefficients(DEHUM);
const dir = mkdtempSync(join(tmpdir(), "clippet-validate-"));
const DUR = 14;

function makeClip(): string {
  const file = join(dir, "source.mp4");
  // oxfmt-ignore
  ffmpeg([
    "-v", "error", "-y",
    "-f", "lavfi", "-i", `testsrc2=s=640x360:r=30:d=${DUR}`,
    "-f", "lavfi", "-i", `anoisesrc=c=pink:a=0.30:seed=1:r=48000:d=${DUR}`,
    "-f", "lavfi", "-i", `anoisesrc=c=pink:a=0.18:seed=2:r=48000:d=${DUR}`,
    "-f", "lavfi", "-i", `anoisesrc=c=brown:a=0.5:seed=3:r=48000:d=${DUR}`,
    "-f", "lavfi", "-i", `sine=f=330:r=48000:d=${DUR}`,
    "-filter_complex",
    "[1][2]join=inputs=2:channel_layout=stereo[sys];" +
      "[3]volume=0.5,pan=stereo|c0=c0|c1=0*c0[mic];" +
      "[4]volume=0.35[mono]",
    "-map", "0:v", "-map", "[sys]", "-map", "[mic]", "-map", "[mono]",
    "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "192k",
    file,
  ]);
  return file;
}

interface Stereo {
  L: Float32Array;
  R: Float32Array;
}

function preview(pcm: Float32Array[], settings: Setting[], start: number, end: number): Stereo & { clip: Uint8Array } {
  const f0 = Math.round(start * SAMPLE_RATE);
  const n = Math.round((end - start) * SAMPLE_RATE);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const peaks = new Float32Array(2);
  // A track's Dehum filter is run from cold over what leads up to the start, as the worklet runs it.
  const states = pcm.map((p, t) => {
    if (!settings[t]!.dehum) return null;
    const state = coldState(COEFFS);
    filterTrack(p, p.length >> 1, f0 - DEHUM.lead, DEHUM.lead, null, 1, 1, COEFFS, state);
    return state;
  });
  const wet = new Float32Array(256);
  // Render in worklet-sized quanta, exactly as the preview does.
  for (let o = 0; o < n; o += 128) {
    const c = Math.min(128, n - o);
    pcm.forEach((p, t) => {
      const setting = settings[t]!;
      const g = dbToGain(setting.db);
      const m = setting.mono ? 1 : 0;
      const state = states[t];
      if (!state) return mixTrack(p, p.length >> 1, f0 + o, c, L.subarray(o), R.subarray(o), g, g, m, m, peaks, 0);
      filterTrack(p, p.length >> 1, f0 + o, c, wet, 1, 1, COEFFS, state);
      mixTrack(wet, c, 0, c, L.subarray(o), R.subarray(o), g, g, m, m, peaks, 0);
    });
  }

  // Flag the clipping samples, then widen each flag by the guard.
  const clip = new Uint8Array(n);
  let until = -1;
  for (let i = 0; i < n; i++) {
    if (Math.abs(L[i]!) < CLIP_LEVEL && Math.abs(R[i]!) < CLIP_LEVEL) continue;
    for (let k = Math.max(until + 1, i - CLIP_GUARD); k <= Math.min(n - 1, i + CLIP_GUARD); k++) clip[k] = 1;
    until = i + CLIP_GUARD;
  }
  return { L, R, clip };
}

function exported(
  src: string,
  stamps: (Float64Array | null)[],
  sources: Source[],
  settings: Setting[],
  start: number,
  end: number,
  tag: string,
): Stereo {
  const out = join(dir, `out-${tag}.mp4`);
  ffmpeg(
    exportArgs({
      input: src,
      output: out,
      start,
      duration: end - start,
      encoder,
      source: basename(src),
      stamps,
      tracks: settings.map((s, i) => ({
        channels: sources[i]!.channels,
        gain: dbToGain(s.db),
        mono: s.mono,
        filter: s.dehum ? DEHUM : undefined,
      })),
    }),
  );
  const pcm = decode(out, 0, 2);
  const n = pcm.length >> 1;
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    L[i] = pcm[2 * i]!;
    R[i] = pcm[2 * i + 1]!;
  }
  return { L, R };
}

const s = (db: number, mono = false, dehum = false): Setting => ({ db, mono, dehum });

// The mic records on the left channel only and is always folded to mono in
// practice, so every case sets it to mono; left-only playback is not tested.
//
// The synthetic mic is brown noise, which is mostly below 100 Hz, so its Dehum
// filter takes a good part of it away. A filter that differed between the
// preview and the export would show there at once.

const CLIPS: Clip[] = [
  {
    name: "synthetic",
    file: makeClip,
    sources: [
      { name: "system (stereo)", channels: 2 },
      { name: "mic (left only)", channels: 2 },
      { name: "mono track", channels: 1 },
    ],
    cases: [
      { label: "unity, mic mono", start: 0, end: DUR, settings: [s(0), s(0, true), s(0)] },
      { label: "mic mono +6, system -9", start: 2.25, end: 11.5, settings: [s(-9), s(6, true), s(-3)] },
      {
        label: "everything mono, mixed gains",
        start: 4,
        end: 9.137,
        settings: [s(3.5, true), s(-14.2, true), s(-30, true)],
      },
      { label: "quiet", start: 1, end: 13, settings: [s(-40), s(-24.7, true), s(11)] },
      { label: "mic through Dehum", start: 0, end: DUR, settings: [s(0), s(0, true, true), s(0)] },
      { label: "mic through Dehum +6, from partway", start: 3.7, end: 9.4, settings: [s(-9), s(6, true, true), s(-3)] },
      // Loud enough that the system audio clips, to exercise the clipping exclusion.
      { label: "system boosted into clipping", start: 6, end: 12, settings: [s(12), s(-12, true), s(-30)] },
    ],
  },
  {
    name: "deadlock (real capture)",
    file: () => join(dirname(fileURLToPath(import.meta.url)), "fixtures", "deadlock.mp4"),
    sources: [
      { name: "game", channels: 2 },
      { name: "mic", channels: 2 },
    ],
    cases: [
      // The capture is quiet. Game at +6 dB and mic at +12 dB is how it would be mixed, and
      // even with every fader at its top nothing in it clips.
      { label: "game +6, mic +12 mono, whole clip", start: 0, end: 59.9, settings: [s(6), s(12, true)] },
      { label: "unity, mic mono", start: 18.4, end: 42.067, settings: [s(0), s(0, true)] },
      { label: "mic boosted, game ducked", start: 11.313, end: 19.85, settings: [s(-12), s(12, true)] },
      { label: "both mono, short", start: 13.3, end: 16.05, settings: [s(3, true), s(7.5, true)] },
      { label: "tail of the clip", start: 48.5, end: 59.9, settings: [s(6), s(12, true)] },
      { label: "game +6, mic +12 mono through Dehum", start: 0, end: 59.9, settings: [s(6), s(12, true, true)] },
      { label: "mic through Dehum, short", start: 13.3, end: 16.05, settings: [s(3), s(7.5, true, true)] },
    ],
  },
];

let worst = 0;
let failures = 0;
let ignored = 0;
try {
  console.log(`encoder: ${encoder}`);
  for (const [ki, clip] of CLIPS.entries()) {
    console.log(`\n=== ${clip.name} ===`);
    const src = clip.file();
    const stamps = await stampsOf(src);
    const pcm = clip.sources.map((source, i) => decode(src, i, source.channels));

    clip.cases.forEach((c, ci) => {
      console.log(`\n${c.label}  [${c.start}s -> ${c.end}s]`);
      // Each track on its own (the others pulled down to silence), then the mix.
      const runs = [
        ...clip.sources.map((source, t) => {
          const own = c.settings[t]!;
          return {
            label: `${source.name} @ ${own.db} dB${own.mono ? " mono" : ""}${own.dehum ? " dehum" : ""}`,
            settings: c.settings.map((x, i) => (i === t ? x : { ...x, db: MIN_DB })),
          };
        }),
        { label: "full mix", settings: c.settings },
      ];
      runs.forEach((r, ri) => {
        const pre = preview(pcm, r.settings, c.start, c.end);
        const exp = exported(src, stamps, clip.sources, r.settings, c.start, c.end, `${ki}-${ci}-${ri}`);
        // The export runs a few samples long (AAC frame padding); compare the shared span.
        const n = Math.min(pre.L.length, exp.L.length);
        const cols = (["L", "R"] as const).map((ch) => {
          const p = rmsDb(pre[ch], n, pre.clip);
          const e = rmsDb(exp[ch], n, pre.clip);
          if (p < -90 && e < -90) return `${ch} silent`;
          const d = e - p;
          worst = Math.max(worst, Math.abs(d));
          if (Math.abs(d) >= TOLERANCE_DB) failures++;
          return `${ch} preview ${p.toFixed(2)}  export ${e.toFixed(2)}  Δ ${d >= 0 ? "+" : ""}${d.toFixed(3)} dB`;
        });
        let skipped = 0;
        for (let i = 0; i < n; i++) skipped += pre.clip[i]!;
        if (skipped) {
          ignored++;
          cols.push(`ignored ${((skipped / SAMPLE_RATE) * 1000).toFixed(0)} ms of clipping`);
        }
        console.log(`  ${r.label.padEnd(34)} ${cols.join("   |   ")}`);
      });
    });
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

if (ignored) {
  console.log("\nClipping was ignored where noted: the export may handle clipping its own way, so");
  console.log("levels are only compared where the mix stays below 95% of full scale.");
}
console.log(`\nworst deviation: ${worst.toFixed(3)} dB (limit ${TOLERANCE_DB} dB)`);
console.log(failures ? "FAIL" : "PASS");
process.exit(failures ? 1 : 0);
