import fs from 'node:fs';
import type { Trim } from '@shared/types';
import { jsonWriter, userFile } from './jsonFile';
import { isInside } from './library';

// The in and out points of clips that have been trimmed but not exported yet.
// Each entry remembers the file's mtime and size, so a different file that
// later takes the same path does not inherit a selection made for another clip.

interface Entry {
  s: number;
  e: number;
  m: number;
  z: number;
}

const FILE = 'trims.json';

let trims: Record<string, Entry> | null = null;
const writer = jsonWriter(FILE, () => JSON.stringify(trims));

export const flushTrims = writer.flush;

function load(): Record<string, Entry> {
  if (trims) return trims;
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(userFile(FILE), 'utf-8'));
    trims = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, Entry>) : {};
  } catch {
    trims = {};
  }
  return trims;
}

/**
 * What is at `clip` now: the file's stamp, `null` when nothing is there, or
 * `undefined` when that could not be found out, as with a drive that is busy.
 */
async function stamp(clip: string): Promise<Pick<Entry, 'm' | 'z'> | null | undefined> {
  try {
    const st = await fs.promises.stat(clip);
    return { m: st.mtimeMs, z: st.size };
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ENOENT' ? null : undefined;
  }
}

export async function getTrim(clip: string): Promise<Trim | undefined> {
  const entry = load()[clip];
  if (!entry) return undefined;
  const now = await stamp(clip);
  if (now === undefined) return undefined;
  if (now?.m === entry.m && now.z === entry.z) return { start: entry.s, end: entry.e };
  // The clip is gone, or another file has taken its path.
  forgetTrim(clip);
  return undefined;
}

/** `null` means the whole clip is selected again, which needs no entry. */
export async function setTrim(clip: string, trim: Trim | null): Promise<void> {
  if (!trim) return forgetTrim(clip);
  const { start, end } = trim;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) return;
  const now = await stamp(clip);
  if (!now) return;
  load()[clip] = { s: start, e: end, ...now };
  writer.schedule();
}

export function forgetTrim(clip: string): void {
  const all = load();
  if (!(clip in all)) return;
  delete all[clip];
  writer.schedule();
}

/**
 * Drops entries for clips that have left the library under `root`. A scan also
 * leaves out what it could not read at that moment, so a clip missing from
 * `clips` only loses its entry once its file is confirmed gone.
 */
export async function pruneTrims(root: string, clips: Set<string>): Promise<void> {
  const missing = Object.keys(load()).filter((p) => isInside(root, p) && !clips.has(p));
  const stamps = await Promise.all(missing.map(stamp));
  missing.forEach((p, i) => {
    if (stamps[i] === null) forgetTrim(p);
  });
}
