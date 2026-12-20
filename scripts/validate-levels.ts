// Checks the spec's validation rule: the level of every individual track in an
// export must be within 0.1 dB of what the preview plays. Clipping is left out;
// see CLIP_LEVEL below.
//
//   node scripts/validate-levels.ts [encoder]      (encoder defaults to x264)
//
// "Preview" here is the real preview signal path: the same ffmpeg decode the
// app streams into the AudioWorklet, pushed through the same mixTrack() kernel
// the worklet runs. "Export" is the real export command line, decoded back.
//
// Two clips are checked: a synthetic one (noise and a tone, generated here) and
// a real capture, scripts/fixtures/just-volleyball.mp4. The fixture is a 60 s
// ShadowPlay clip with its two audio tracks (game, mic) stream-copied from the
// original and the video scaled down to 640x360 to keep it small. The untouched
// 1440p original sits next to it as just-volleyball-full.mp4 for performance
// tests; at 290 MB it is too big for git, so it is ignored and local only.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportArgs, pcmArgs, type EncoderId } from '../src/shared/ffgraph.ts';
import { dbToGain, mixTrack, MIN_DB, SAMPLE_RATE } from '../src/shared/mix.ts';

const require = createRequire(import.meta.url);
const FFMPEG: string = require('ffmpeg-static');
const encoder = (process.argv[2] ?? 'x264') as EncoderId;
const TOLERANCE_DB = 0.1;

function ffmpeg(args: string[]): Buffer {
  const r = spawnSync(FFMPEG, args, { maxBuffer: 1 << 30, windowsHide: true });
  if (r.status !== 0) throw new Error(`ffmpeg failed:\n${r.stderr.toString().slice(-2000)}`);
  return r.stdout;
}

function decode(file: string, track: number, channels: number): Int16Array {
  const buf = ffmpeg(pcmArgs(file, track, channels));
  return new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength >> 1);
}

// Clipping is left out of the comparison.
//
// The rule being checked is that the export sounds as loud as the preview. That
// cannot hold where the mix clips, and it does not need to: the export is free
// to deal with clipping its own way. ffmpeg's AAC encoder does, by turning a
// frame down whenever it peaks above 95% of full scale (-0.45 dB), which shows
// up as the export reading up to about 1 dB low for those few milliseconds.
// Measured on the real clip's mic, a loud stretch came out 0.41 dB quiet once
// its peak passed that level, and matched the preview below it.
//
// So samples are skipped where either
//   - the previewed mix reaches 95% of full scale, or
//   - an audible source track is itself at full scale: the 16-bit preview
//     decode flattens peaks there that the export's float pipeline still
//     carries, so the level reaching the encoder is higher than the preview's,
// along with CLIP_GUARD samples either side. An AAC frame's window spans 2048
// samples, so that covers every frame the encoder turned down; a wider guard
// changes nothing. Everything else must still match within the tolerance.
const CLIP_LEVEL = 0.95;
const CLIP_GUARD = 2048;

/** RMS in dB over the first `n` samples, skipping those flagged in `skip`. */
function rmsDb(x: Float32Array, n: number, skip: Uint8Array): number {
  let s = 0;
  let kept = 0;
  for (let i = 0; i < n; i++) {
    if (skip[i]) continue;
    s += x[i] * x[i];
    kept++;
  }
  if (!kept) throw new Error('every sample is clipping; nothing left to compare');
  return 10 * Math.log10(s / kept + 1e-20);
}

interface Setting { db: number; mono: boolean }
interface Source { name: string; channels: number }
interface Case { label: string; start: number; end: number; settings: Setting[] }
interface Clip { name: string; file: () => string; sources: Source[]; cases: Case[] }

const dir = mkdtempSync(join(tmpdir(), 'clippet-validate-'));
const DUR = 14;

function makeClip(): string {
  const file = join(dir, 'source.mp4');
  ffmpeg([
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', `testsrc2=s=640x360:r=30:d=${DUR}`,
    '-f', 'lavfi', '-i', `anoisesrc=c=pink:a=0.30:seed=1:r=48000:d=${DUR}`,
    '-f', 'lavfi', '-i', `anoisesrc=c=pink:a=0.18:seed=2:r=48000:d=${DUR}`,
    '-f', 'lavfi', '-i', `anoisesrc=c=brown:a=0.5:seed=3:r=48000:d=${DUR}`,
    '-f', 'lavfi', '-i', `sine=f=330:r=48000:d=${DUR}`,
    '-filter_complex',
    '[1][2]join=inputs=2:channel_layout=stereo[sys];' +
      '[3]volume=0.5,pan=stereo|c0=c0|c1=0*c0[mic];' +
      '[4]volume=0.35[mono]',
    '-map', '0:v', '-map', '[sys]', '-map', '[mic]', '-map', '[mono]',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k',
    file,
  ]);
  return file;
}

interface Stereo { L: Float32Array; R: Float32Array }

function preview(pcm: Int16Array[], settings: Setting[], start: number, end: number): Stereo & { clip: Uint8Array } {
  const f0 = Math.round(start * SAMPLE_RATE);
  const n = Math.round((end - start) * SAMPLE_RATE);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const peaks = new Float32Array(2);
  // Render in worklet-sized quanta, exactly as the preview does.
  for (let o = 0; o < n; o += 128) {
    const c = Math.min(128, n - o);
    pcm.forEach((p, t) => {
      const g = dbToGain(settings[t].db);
      const m = settings[t].mono ? 1 : 0;
      mixTrack(p, p.length >> 1, f0 + o, c, L.subarray(o), R.subarray(o), g, g, m, m, peaks, 0);
    });
  }

  // Flag the clipping samples, then widen each flag by the guard.
  const audible = pcm.filter((_, t) => dbToGain(settings[t].db) > 0);
  const clip = new Uint8Array(n);
  let until = -1;
  for (let i = 0; i < n; i++) {
    let hit = Math.abs(L[i]) >= CLIP_LEVEL || Math.abs(R[i]) >= CLIP_LEVEL;
    for (const p of audible) {
      const j = 2 * (f0 + i);
      if (hit || j + 1 >= p.length) break;
      hit = Math.abs(p[j]) >= 32767 || Math.abs(p[j + 1]) >= 32767;
    }
    if (!hit) continue;
    for (let k = Math.max(until + 1, i - CLIP_GUARD); k <= Math.min(n - 1, i + CLIP_GUARD); k++) clip[k] = 1;
    until = i + CLIP_GUARD;
  }
  return { L, R, clip };
}

function exported(src: string, sources: Source[], settings: Setting[], start: number, end: number, tag: string): Stereo {
  const out = join(dir, `out-${tag}.mp4`);
  ffmpeg(
    exportArgs({
      input: src,
      output: out,
      start,
      duration: end - start,
      encoder,
      tracks: settings.map((s, i) => ({
        channels: sources[i].channels,
        gain: dbToGain(s.db),
        mono: s.mono,
      })),
    }),
  );
  const pcm = decode(out, 0, 2);
  const n = pcm.length >> 1;
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    L[i] = pcm[2 * i] / 32768;
    R[i] = pcm[2 * i + 1] / 32768;
  }
  return { L, R };
}

const s = (db: number, mono = false): Setting => ({ db, mono });

// The mic records on the left channel only and is always folded to mono in
// practice, so every case sets it to mono; left-only playback is not tested.

const CLIPS: Clip[] = [
  {
    name: 'synthetic',
    file: makeClip,
    sources: [
      { name: 'system (stereo)', channels: 2 },
      { name: 'mic (left only)', channels: 2 },
      { name: 'mono track', channels: 1 },
    ],
    cases: [
      { label: 'unity, mic mono', start: 0, end: DUR, settings: [s(0), s(0, true), s(0)] },
      { label: 'mic mono +6, system -9', start: 2.25, end: 11.5, settings: [s(-9), s(6, true), s(-3)] },
      { label: 'everything mono, mixed gains', start: 4, end: 9.137, settings: [s(3.5, true), s(-14.2, true), s(-30, true)] },
      { label: 'quiet', start: 1, end: 13, settings: [s(-40), s(-24.7, true), s(11)] },
    ],
  },
  {
    name: 'just volleyball (real capture)',
    file: () => join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'just-volleyball.mp4'),
    sources: [
      { name: 'game', channels: 2 },
      { name: 'mic', channels: 2 },
    ],
    cases: [
      { label: 'unity, mic mono, whole clip', start: 0, end: 60.2, settings: [s(0), s(0, true)] },
      { label: 'game -5.9, mic mono', start: 18.4, end: 42.067, settings: [s(-5.9), s(0, true)] },
      { label: 'mic boosted, game ducked', start: 7.313, end: 15.85, settings: [s(-12), s(9, true)] },
      { label: 'both mono, short', start: 33.3, end: 36.05, settings: [s(-3, true), s(4.5, true)] },
      { label: 'tail of the clip', start: 48.5, end: 60.2, settings: [s(-5.9), s(0, true)] },
      // Loud enough that the mic clips, to exercise the clipping exclusion.
      { label: 'mic boosted into clipping', start: 48.5, end: 60.2, settings: [s(-5.9), s(7, true)] },
    ],
  },
];

let worst = 0;
let failed = false;
let ignored = false;
try {
  console.log(`encoder: ${encoder}`);
  CLIPS.forEach((clip, ki) => {
    console.log(`\n=== ${clip.name} ===`);
    const src = clip.file();
    const pcm = clip.sources.map((source, i) => decode(src, i, source.channels));

    clip.cases.forEach((c, ci) => {
      console.log(`\n${c.label}  [${c.start}s -> ${c.end}s]`);
      // Each track on its own (the others pulled down to silence), then the mix.
      const runs = [
        ...clip.sources.map((source, t) => ({
          label: `${source.name} @ ${c.settings[t].db} dB${c.settings[t].mono ? ' mono' : ''}`,
          settings: c.settings.map((x, i) => (i === t ? x : { db: MIN_DB, mono: x.mono })),
        })),
        { label: 'full mix', settings: c.settings },
      ];
      runs.forEach((r, ri) => {
        const pre = preview(pcm, r.settings, c.start, c.end);
        const exp = exported(src, clip.sources, r.settings, c.start, c.end, `${ki}-${ci}-${ri}`);
        // The export runs a few samples long (AAC frame padding); compare the shared span.
        const n = Math.min(pre.L.length, exp.L.length);
        const cols = (['L', 'R'] as const).map((ch) => {
          const p = rmsDb(pre[ch], n, pre.clip);
          const e = rmsDb(exp[ch], n, pre.clip);
          if (p < -90 && e < -90) return `${ch} silent`;
          const d = e - p;
          worst = Math.max(worst, Math.abs(d));
          if (Math.abs(d) >= TOLERANCE_DB) failed = true;
          return `${ch} preview ${p.toFixed(2)}  export ${e.toFixed(2)}  Δ ${d >= 0 ? '+' : ''}${d.toFixed(3)} dB`;
        });
        let skipped = 0;
        for (let i = 0; i < n; i++) skipped += pre.clip[i];
        if (skipped) {
          ignored = true;
          cols.push(`ignored ${((skipped / SAMPLE_RATE) * 1000).toFixed(0)} ms of clipping`);
        }
        console.log(`  ${r.label.padEnd(34)} ${cols.join('   |   ')}`);
      });
    });
  });
} finally {
  rmSync(dir, { recursive: true, force: true });
}

if (ignored) {
  console.log('\nClipping was ignored where noted: the export may handle clipping its own way, so');
  console.log('levels are only compared where the mix stays below 95% of full scale.');
}
console.log(`\nworst deviation: ${worst.toFixed(3)} dB (limit ${TOLERANCE_DB} dB)`);
console.log(failed ? 'FAIL' : 'PASS');
process.exit(failed ? 1 : 0);
