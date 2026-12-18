// Checks the spec's validation rule: the level of every individual track in an
// export must be within 0.1 dB of what the preview plays.
//
//   node scripts/validate-levels.ts [encoder]      (encoder defaults to x264)
//
// "Preview" here is the real preview signal path: the same ffmpeg decode the
// app streams into the AudioWorklet, pushed through the same mixTrack() kernel
// the worklet runs. "Export" is the real export command line, decoded back.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

function rmsDb(x: Float32Array): number {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i] * x[i];
  return 10 * Math.log10(s / x.length + 1e-20);
}

interface Setting { db: number; mono: boolean }
interface Source { name: string; channels: number }

const dir = mkdtempSync(join(tmpdir(), 'clippet-validate-'));
const DUR = 14;
const SOURCES: Source[] = [
  { name: 'system (stereo)', channels: 2 },
  { name: 'mic (left only)', channels: 2 },
  { name: 'mono track', channels: 1 },
];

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

function preview(pcm: Int16Array[], settings: Setting[], start: number, end: number) {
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
  return [rmsDb(L), rmsDb(R)];
}

function exported(src: string, settings: Setting[], start: number, end: number, tag: string) {
  const out = join(dir, `out-${tag}.mp4`);
  ffmpeg(
    exportArgs({
      input: src,
      output: out,
      start,
      duration: end - start,
      encoder,
      tracks: settings.map((s, i) => ({
        channels: SOURCES[i].channels,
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
  return [rmsDb(L), rmsDb(R)];
}

const CASES: { label: string; start: number; end: number; settings: Setting[] }[] = [
  { label: 'unity, stereo', start: 0, end: DUR, settings: [{ db: 0, mono: false }, { db: 0, mono: false }, { db: 0, mono: false }] },
  { label: 'mic mono +6, system -9', start: 2.25, end: 11.5, settings: [{ db: -9, mono: false }, { db: 6, mono: true }, { db: -3, mono: false }] },
  { label: 'everything mono, mixed gains', start: 4, end: 9.137, settings: [{ db: 3.5, mono: true }, { db: -14.2, mono: true }, { db: -30, mono: true }] },
  { label: 'quiet', start: 1, end: 13, settings: [{ db: -40, mono: false }, { db: -24.7, mono: false }, { db: 11, mono: false }] },
];

let worst = 0;
let failed = false;
try {
  console.log(`encoder: ${encoder}`);
  const src = makeClip();
  const pcm = SOURCES.map((s, i) => decode(src, i, s.channels));

  CASES.forEach((c, ci) => {
    console.log(`\n${c.label}  [${c.start}s -> ${c.end}s]`);
    // Each track on its own (the others pulled down to silence), then the mix.
    const runs = [
      ...SOURCES.map((s, t) => ({
        label: `${s.name} @ ${c.settings[t].db} dB${c.settings[t].mono ? ' mono' : ''}`,
        settings: c.settings.map((x, i) => (i === t ? x : { db: MIN_DB, mono: x.mono })),
      })),
      { label: 'full mix', settings: c.settings },
    ];
    runs.forEach((r, ri) => {
      const p = preview(pcm, r.settings, c.start, c.end);
      const e = exported(src, r.settings, c.start, c.end, `${ci}-${ri}`);
      const cols = ['L', 'R'].map((ch, k) => {
        if (p[k] < -90 && e[k] < -90) return `${ch} silent`;
        const d = e[k] - p[k];
        worst = Math.max(worst, Math.abs(d));
        if (Math.abs(d) >= TOLERANCE_DB) failed = true;
        return `${ch} preview ${p[k].toFixed(2)}  export ${e[k].toFixed(2)}  Δ ${d >= 0 ? '+' : ''}${d.toFixed(3)} dB`;
      });
      console.log(`  ${r.label.padEnd(34)} ${cols.join('   |   ')}`);
    });
  });
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(`\nworst deviation: ${worst.toFixed(3)} dB (limit ${TOLERANCE_DB} dB)`);
console.log(failed ? 'FAIL' : 'PASS');
process.exit(failed ? 1 : 0);
