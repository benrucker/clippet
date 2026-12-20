import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { Trim } from '@shared/types';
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

let trims: Record<string, Entry> | null = null;
let timer: NodeJS.Timeout | null = null;

const file = (): string => path.join(app.getPath('userData'), 'trims.json');

function load(): Record<string, Entry> {
  if (trims) return trims;
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(file(), 'utf-8'));
    trims = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, Entry>) : {};
  } catch {
    trims = {};
  }
  return trims;
}

export function flushTrims(): void {
  if (!timer || !trims) return;
  clearTimeout(timer);
  timer = null;
  try {
    const tmp = file() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(trims));
    fs.renameSync(tmp, file());
  } catch (e) {
    console.error('could not save trims', e);
  }
}

function saveSoon(): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(flushTrims, 400);
}

export async function getTrim(clip: string): Promise<Trim | undefined> {
  const entry = load()[clip];
  if (!entry) return undefined;
  try {
    const st = await fs.promises.stat(clip);
    if (st.mtimeMs === entry.m && st.size === entry.z) return { start: entry.s, end: entry.e };
  } catch {
    /* the clip is gone: fall through and drop its entry */
  }
  forgetTrim(clip);
  return undefined;
}

/** `null` means the whole clip is selected again, which needs no entry. */
export async function setTrim(clip: string, trim: Trim | null): Promise<void> {
  if (!trim) return forgetTrim(clip);
  const { start, end } = trim;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) return;
  try {
    const st = await fs.promises.stat(clip);
    load()[clip] = { s: start, e: end, m: st.mtimeMs, z: st.size };
    saveSoon();
  } catch {
    /* nothing to remember a selection for */
  }
}

export function forgetTrim(clip: string): void {
  const all = load();
  if (!(clip in all)) return;
  delete all[clip];
  saveSoon();
}

/** Drops entries for clips that are no longer in the library under `root`. */
export function pruneTrims(root: string, clips: Set<string>): void {
  const all = load();
  let changed = false;
  for (const p of Object.keys(all)) {
    if (isInside(root, p) && !clips.has(p)) {
      delete all[p];
      changed = true;
    }
  }
  if (changed) saveSoon();
}
