import fs from "node:fs";
import type { TrackEffects, Trim } from "@shared/types";
import { jsonWriter, userFile } from "./jsonFile";
import { isInside } from "./library";
import { trimsFormat, type Entries } from "./trimsFormat";
import {
  isOf,
  remembered,
  withoutEntries,
  withoutTrim,
  withPart,
  type Part,
  type Remembered,
  type Stamp,
} from "./trimsState";
import { turns } from "./turns";
import { loadVersioned, serialize } from "./versioned";

// What is remembered of each recording: the selection last made on it, and the
// mix last set on it. The selection stays after an export, so the next clip cut
// from the recording starts from it. Each entry remembers the file's mtime and
// size, so a different file that later takes the same path does not inherit
// what was remembered of another recording. trimsState.ts decides what a change
// makes of the entries.

const FILE = "trims.json";

/**
 * What is asked of one recording happens in the order it was asked. Finding out
 * which file is at a path takes a moment, and without this a recording opened
 * just after a save could be read as it was before it.
 */
const inTurn = turns();

/** The one thing here that changes, and only `update` changes it. Null until the file has been read. */
let trims: Entries | null = null;
const writer = jsonWriter(FILE, () => serialize(trimsFormat, { clips: load() }));

export const flushTrims = writer.flush;

function load(): Entries {
  trims ??= loadVersioned(userFile(FILE), trimsFormat).clips;
  return trims;
}

/** Replaces the trims with what `change` makes of them as they are now, and saves them if that is anything new. */
function update(change: (all: Entries) => Entries): void {
  const before = load();
  const after = change(before);
  if (after === before) return;
  trims = after;
  writer.schedule();
}

/**
 * What is at `recording` now: the file's stamp, `null` when nothing is there, or
 * `undefined` when that could not be found out, as with a drive that is busy.
 */
async function stamp(recording: string): Promise<Stamp | null | undefined> {
  try {
    const st = await fs.promises.stat(recording);
    return { m: st.mtimeMs, z: st.size };
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT" ? null : undefined;
  }
}

export function getRemembered(recording: string): Promise<Remembered> {
  return inTurn(recording, async () => {
    const entry = load()[recording];
    if (!entry) return {};
    const now = await stamp(recording);
    if (now === undefined) return {};
    if (now && isOf(entry, now)) return remembered(entry);
    // The recording is gone, or another file has taken its path.
    update((all) => withoutEntries(all, [recording]));
    return {};
  });
}

/** Remembers `part` of `recording`, if its file is there. */
function remember(recording: string, part: Part): Promise<void> {
  return inTurn(recording, async () => {
    const now = await stamp(recording);
    if (now) update((all) => withPart(all, recording, now, part));
  });
}

/** `null` means the whole recording is selected again, which needs nothing remembered. */
export function setTrim(recording: string, trim: Trim | null): Promise<void> {
  if (!trim) return inTurn(recording, () => Promise.resolve(update((all) => withoutTrim(all, recording))));
  const { start, end } = trim;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) return Promise.resolve();
  return remember(recording, { s: start, e: end });
}

/** The mix set on `recording`: its fader levels in dB, its mono toggles and its effects, by track. */
export function setMix(recording: string, levels: number[], mono: boolean[], effects: TrackEffects[]): Promise<void> {
  if (levels.length === 0 || !levels.every(Number.isFinite)) return Promise.resolve();
  return remember(recording, { db: levels, mono, fx: effects });
}

/**
 * Drops entries for recordings that have left the library under `root`. A scan
 * also leaves out what it could not read at that moment, so a recording missing
 * from `recordings` only loses its entry once its file is confirmed gone.
 */
export async function pruneTrims(root: string, recordings: Set<string>): Promise<void> {
  const missing = Object.keys(load()).filter((p) => isInside(root, p) && !recordings.has(p));
  const stamps = await Promise.all(missing.map(stamp));
  update((all) =>
    withoutEntries(
      all,
      missing.filter((_, i) => stamps[i] === null),
    ),
  );
}
