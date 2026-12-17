import { spawn } from 'node:child_process';
import ffmpegStatic from 'ffmpeg-static';
import ffprobeStatic from 'ffprobe-static';

// When packaged, binaries live outside the asar archive.
const unpacked = (p: string): string => p.replace('app.asar', 'app.asar.unpacked');

export const FFMPEG = unpacked(ffmpegStatic as unknown as string);
export const FFPROBE = unpacked(ffprobeStatic.path);

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Run a binary to completion, collecting (bounded) output. Never rejects. */
export function run(bin: string, args: string[]): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn(bin, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d: Buffer) => {
      if (stdout.length < 4_000_000) stdout += d.toString();
    });
    child.stderr.on('data', (d: Buffer) => {
      stderr = (stderr + d.toString()).slice(-16_000);
    });
    child.on('error', (e) => resolve({ code: -1, stdout, stderr: stderr + String(e) }));
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}
