import { app } from 'electron';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { MicState, ThumbResult } from '@shared/types';
import { FFMPEG, run } from './ffmpeg';
import { probe } from './probe';

// Thumbnails are cached on disk, keyed by path + mtime + size, so a re-exported
// clip gets a fresh one and everything else is generated exactly once. The same
// pass listens to the microphone track, so a clip that recorded no voice can be
// flagged in the grid.

const CONCURRENCY = 3;

export const thumbsDir = (): string => path.join(app.getPath('userData'), 'thumbs');
const indexFile = (): string => path.join(thumbsDir(), 'index.json');

interface Entry {
  d: number;
  mic: MicState;
}
/** Bare numbers are entries written before the microphone check existed. */
type Index = Record<string, Entry | number>;

/** A track that never rises above this is a muted or unplugged microphone, not a quiet room. */
const SILENCE_DB = -70;

let index: Index | null = null;
let indexTimer: NodeJS.Timeout | null = null;
const pending = new Map<string, Promise<ThumbResult>>();
const queue: (() => Promise<void>)[] = [];
let active = 0;

async function loadIndex(): Promise<Index> {
  if (index) return index;
  await fs.mkdir(thumbsDir(), { recursive: true });
  try {
    index = JSON.parse(await fs.readFile(indexFile(), 'utf-8')) as Index;
  } catch {
    index = {};
  }
  return index;
}

function saveIndexSoon(): void {
  if (indexTimer) return;
  indexTimer = setTimeout(() => {
    indexTimer = null;
    if (index) fs.writeFile(indexFile(), JSON.stringify(index)).catch(() => {});
  }, 1500);
}

function pump(): void {
  while (active < CONCURRENCY && queue.length) {
    // Newest request first: whatever just scrolled into view matters most.
    const job = queue.pop()!;
    active++;
    void job().finally(() => {
      active--;
      pump();
    });
  }
}

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

function parseDuration(stderr: string): number {
  const m = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
}

async function generate(clip: string, out: string): Promise<number> {
  const tail = ['-an', '-sn', '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '5', '-y', out];
  // Instant replays are saved right after the moment worth keeping, so a frame
  // near the end represents the clip better than the first one.
  let r = await run(FFMPEG, ['-hide_banner', '-sseof', '-6', '-i', clip, ...tail]);
  if (!(await exists(out))) {
    r = await run(FFMPEG, ['-hide_banner', '-i', clip, ...tail]);
  }
  if (!(await exists(out))) throw new Error('no frame');
  return parseDuration(r.stderr);
}

async function micState(clip: string): Promise<MicState> {
  try {
    const mic = (await probe(clip)).audio.find((t) => t.mic);
    if (!mic) return 'none';
    const r = await run(FFMPEG, [
      '-hide_banner', '-nostats', '-vn', '-sn', '-dn',
      '-i', clip,
      '-map', `0:a:${mic.index}`,
      '-af', 'volumedetect',
      '-f', 'null', '-',
    ]);
    const m = /max_volume:\s*(-?[\d.]+|-?inf) dB/.exec(r.stderr);
    if (!m) return 'none';
    const peak = m[1].includes('inf') ? -Infinity : Number(m[1]);
    return peak <= SILENCE_DB ? 'silent' : 'ok';
  } catch {
    return 'none';
  }
}

export function ensureThumb(clip: string): Promise<ThumbResult> {
  const existing = pending.get(clip);
  if (existing) return existing;

  const p = (async (): Promise<ThumbResult> => {
    const idx = await loadIndex();
    const st = await fs.stat(clip);
    const key = createHash('sha1').update(`${clip}|${st.mtimeMs}|${st.size}`).digest('hex').slice(0, 24);
    const out = path.join(thumbsDir(), `${key}.jpg`);
    const url = `clippet://thumb/${key}.jpg`;
    const known = idx[key];
    const hasImage = known !== undefined && (await exists(out));
    if (hasImage && typeof known === 'object') return { url, duration: known.d, mic: known.mic };

    return new Promise<ThumbResult>((resolve) => {
      queue.push(async () => {
        try {
          const [duration, mic] = await Promise.all([
            hasImage ? (known as number) : generate(clip, out),
            micState(clip),
          ]);
          idx[key] = { d: duration, mic };
          saveIndexSoon();
          resolve({ url, duration, mic });
        } catch {
          resolve({ url: null, duration: 0, mic: 'none' });
        }
      });
      pump();
    });
  })()
    .catch((): ThumbResult => ({ url: null, duration: 0, mic: 'none' }))
    .finally(() => pending.delete(clip));

  pending.set(clip, p);
  return p;
}
