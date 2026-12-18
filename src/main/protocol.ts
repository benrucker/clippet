import { protocol } from 'electron';
import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { pcmArgs } from '@shared/ffgraph';
import { getConfig } from './config';
import { FFMPEG } from './ffmpeg';
import { isInside } from './library';
import { thumbsDir } from './thumbs';

// clippet://media/?p=<path>          the clip itself, with Range support for seeking
// clippet://pcm/?p=<path>&t=N&c=N    one audio track decoded to s16le stereo 48 kHz
// clippet://thumb/<key>.jpg          a cached thumbnail

const MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/mp4',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
};

const CORS = { 'Access-Control-Allow-Origin': '*' };

/** Open file streams per clip, so they can be released before the file is moved. */
const openStreams = new Map<string, Set<Readable>>();

export function releaseFile(file: string): void {
  const set = openStreams.get(file);
  if (!set) return;
  for (const s of set) s.destroy();
  openStreams.delete(file);
}

/**
 * Node stream -> web stream with backpressure, tolerant of the consumer going
 * away mid-read (Chromium abandons media range requests constantly).
 */
function toWeb(src: Readable, onDone: () => void): ReadableStream<Uint8Array> {
  let done = false;
  const finish = (): void => {
    if (done) return;
    done = true;
    onDone();
  };
  return new ReadableStream<Uint8Array>({
    start(controller) {
      src.on('data', (chunk: Buffer) => {
        if (done) return;
        try {
          controller.enqueue(chunk);
          if ((controller.desiredSize ?? 1) <= 0) src.pause();
        } catch {
          finish();
          src.destroy();
        }
      });
      src.on('end', () => {
        if (!done) {
          try {
            controller.close();
          } catch {
            /* already closed */
          }
        }
        finish();
      });
      src.on('error', (e) => {
        if (!done) {
          try {
            controller.error(e);
          } catch {
            /* already closed */
          }
        }
        finish();
      });
      src.on('close', finish);
    },
    pull() {
      src.resume();
    },
    cancel() {
      finish();
      src.destroy();
    },
  });
}

async function serveMedia(req: Request, file: string): Promise<Response> {
  const { size } = await fs.stat(file);
  const type = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') ?? '');
  let start = 0;
  let end = size - 1;
  if (range) {
    if (range[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(Number(range[2]), size - 1);
    } else if (range[2]) {
      start = Math.max(0, size - Number(range[2]));
    }
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { ...CORS, 'Content-Range': `bytes */${size}` } });
    }
  }
  const stream = createReadStream(file, { start, end, highWaterMark: 1 << 20 });
  let set = openStreams.get(file);
  if (!set) openStreams.set(file, (set = new Set()));
  set.add(stream);
  const body = toWeb(stream, () => openStreams.get(file)?.delete(stream));
  return new Response(body, {
    status: range ? 206 : 200,
    headers: {
      ...CORS,
      'Content-Type': type,
      'Accept-Ranges': 'bytes',
      'Content-Length': String(end - start + 1),
      ...(range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
    },
  });
}

function servePcm(file: string, track: number, channels: number): Response {
  const child = spawn(FFMPEG, pcmArgs(file, track, channels), {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  child.on('error', () => {});
  const body = toWeb(child.stdout, () => {
    if (child.exitCode === null) child.kill();
  });
  return new Response(body, { headers: { ...CORS, 'Content-Type': 'application/octet-stream' } });
}

async function serveThumb(name: string): Promise<Response> {
  if (!/^[a-f0-9]{24}\.jpg$/.test(name)) return new Response(null, { status: 404 });
  const data = await fs.readFile(path.join(thumbsDir(), name));
  return new Response(new Uint8Array(data), {
    headers: { ...CORS, 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=31536000, immutable' },
  });
}

export function registerScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'clippet',
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
    },
  ]);
}

export function installProtocol(): void {
  protocol.handle('clippet', async (req) => {
    try {
      const url = new URL(req.url);
      if (url.hostname === 'thumb') return await serveThumb(url.pathname.slice(1));

      const file = url.searchParams.get('p') ?? '';
      if (!isInside(getConfig().clipsDir, file)) return new Response(null, { status: 403 });
      if (url.hostname === 'media') return await serveMedia(req, file);
      if (url.hostname === 'pcm') {
        const track = Number(url.searchParams.get('t')) || 0;
        const channels = Number(url.searchParams.get('c')) || 2;
        return servePcm(file, track, channels);
      }
      return new Response(null, { status: 404 });
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}
