import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { exportArgs, type EncoderId } from '@shared/ffgraph';
import { dbToGain } from '@shared/mix';
import type { EncoderInfo, ExportProgress, ExportRequest, ExportResult } from '@shared/types';
import { FFMPEG, run } from './ffmpeg';
import { ARCHIVE_DIR } from './library';
import { probe } from './probe';
import { releaseFile } from './protocol';

const LABELS: Record<EncoderId, string> = {
  'nvenc-cuda': 'NVIDIA NVENC',
  nvenc: 'NVIDIA NVENC',
  qsv: 'Intel Quick Sync',
  amf: 'AMD AMF',
  x264: 'x264 (CPU)',
};

const HW: { id: EncoderId; codec: string }[] = [
  { id: 'nvenc', codec: 'h264_nvenc' },
  { id: 'qsv', codec: 'h264_qsv' },
  { id: 'amf', codec: 'h264_amf' },
];

let encoders: Promise<EncoderId[]> | null = null;

/** Hardware encoders that actually work on this machine, best first, then x264. */
export function detectEncoders(): Promise<EncoderId[]> {
  encoders ??= (async () => {
    const ok = await Promise.all(
      HW.map(async ({ codec }) => {
        // Listing an encoder proves nothing; a driver has to accept a real frame.
        const r = await run(FFMPEG, [
          '-v', 'error', '-nostdin',
          '-f', 'lavfi', '-i', 'color=c=black:s=640x360:r=30:d=0.2',
          '-pix_fmt', codec === 'h264_qsv' ? 'nv12' : 'yuv420p',
          '-c:v', codec, '-f', 'null', '-',
        ]);
        return r.code === 0;
      }),
    );
    return [...HW.filter((_, i) => ok[i]).map((h) => h.id), 'x264'];
  })();
  return encoders;
}

export async function bestEncoder(): Promise<EncoderInfo> {
  const id = (await detectEncoders())[0];
  return { id, label: LABELS[id], gpu: id !== 'x264' };
}

let current: { child: ChildProcess | null; cancelled: boolean } | null = null;

export function cancelExport(): void {
  if (!current) return;
  current.cancelled = true;
  current.child?.kill();
}

function encode(args: string[], duration: number, onFraction: (f: number) => void): Promise<{ ok: boolean; log: string }> {
  return new Promise((resolve) => {
    const child = spawn(FFMPEG, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    if (current) current.child = child;
    let log = '';
    let buf = '';
    child.stdout.on('data', (d: Buffer) => {
      buf += d.toString();
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) {
        const m = /^out_time_us=(\d+)/.exec(line);
        if (m) onFraction(Math.min(1, Number(m[1]) / 1e6 / duration));
      }
    });
    child.stderr.on('data', (d: Buffer) => {
      log = (log + d.toString()).slice(-4000);
    });
    child.on('error', (e) => resolve({ ok: false, log: String(e) }));
    child.on('close', (code) => resolve({ ok: code === 0, log }));
  });
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Windows briefly refuses to move files another handle is still letting go of. */
async function renameRetry(from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.rename(from, to);
      return;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (attempt >= 12 || (code !== 'EBUSY' && code !== 'EPERM' && code !== 'EACCES')) throw e;
      await sleep(120);
    }
  }
}

async function uniquePath(dir: string, base: string, ext: string): Promise<string> {
  for (let n = 1; ; n++) {
    const candidate = path.join(dir, n === 1 ? `${base}${ext}` : `${base} (${n})${ext}`);
    try {
      await fs.access(candidate);
    } catch {
      return candidate;
    }
  }
}

export function sanitizeName(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/[. ]+$/, '')
    .trim()
    .slice(0, 180);
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(cleaned) ? '' : cleaned;
}

export async function exportClip(
  req: ExportRequest,
  onProgress: (p: ExportProgress) => void,
): Promise<ExportResult> {
  if (current) return { ok: false, cancelled: false, error: 'An export is already running' };
  const job = (current = { child: null as ChildProcess | null, cancelled: false });
  const dir = path.dirname(req.path);
  const tmp = path.join(dir, `.clippet-${process.pid}-${Date.now()}.tmp`);
  const cleanup = (): Promise<void> => fs.rm(tmp, { force: true }).catch(() => {});

  try {
    const name = sanitizeName(req.name);
    if (!name) return { ok: false, cancelled: false, error: 'That file name is not valid' };

    const [info, stat, available] = await Promise.all([probe(req.path), fs.stat(req.path), detectEncoders()]);
    const start = Math.max(0, Math.min(req.start, info.duration));
    const end = Math.max(start, Math.min(req.end, info.duration));
    const duration = end - start;
    if (duration < 0.05) return { ok: false, cancelled: false, error: 'The selection is empty' };

    // Decoding on the GPU too keeps frames in VRAM end to end; it only works
    // for plain 8-bit 4:2:0, so anything else decodes on the CPU instead.
    const ladder: EncoderId[] = [...available];
    if (available.includes('nvenc') && /^(yuv420p|yuvj420p|nv12)$/.test(info.pixFmt)) {
      ladder.unshift('nvenc-cuda');
    }

    const tracks = info.audio.map((a, i) => ({
      channels: a.channels,
      gain: dbToGain(req.tracks[i]?.db ?? 0),
      mono: req.tracks[i]?.mono ?? false,
    }));

    let used: EncoderId | null = null;
    let log = '';
    for (const encoder of ladder) {
      onProgress({ fraction: 0, encoder: LABELS[encoder] });
      const args = exportArgs({ input: req.path, output: tmp, start, duration, tracks, encoder });
      const r = await encode(args, duration, (fraction) => onProgress({ fraction, encoder: LABELS[encoder] }));
      if (job.cancelled) break;
      if (r.ok) {
        used = encoder;
        break;
      }
      log = r.log;
    }
    if (job.cancelled) {
      await cleanup();
      return { ok: false, cancelled: true, error: 'Export cancelled' };
    }
    if (!used) {
      await cleanup();
      const reason = log.trim().split('\n').filter(Boolean).pop() ?? 'unknown error';
      return { ok: false, cancelled: false, error: `ffmpeg could not render this clip: ${reason}` };
    }

    // The render is complete. Only now does the original move out of the way.
    const archiveDir = path.join(dir, ARCHIVE_DIR);
    await fs.mkdir(archiveDir, { recursive: true });
    const srcExt = path.extname(req.path);
    const archivedPath = await uniquePath(archiveDir, path.basename(req.path, srcExt), srcExt);
    releaseFile(req.path);
    await renameRetry(req.path, archivedPath);

    let outputPath: string;
    try {
      outputPath = await uniquePath(dir, name, '.mp4');
      await renameRetry(tmp, outputPath);
    } catch (e) {
      // Never leave the folder without the clip: put the original back.
      await renameRetry(archivedPath, req.path).catch(() => {});
      throw e;
    }
    // Keep the clip where it was in "most recent first" order.
    await fs.utimes(outputPath, stat.atime, stat.mtime).catch(() => {});

    return { ok: true, outputPath, archivedPath, encoder: LABELS[used] };
  } catch (e) {
    await cleanup();
    return { ok: false, cancelled: false, error: e instanceof Error ? e.message : String(e) };
  } finally {
    current = null;
  }
}
