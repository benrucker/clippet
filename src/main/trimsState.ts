import type { RecordingInfo } from "@shared/types";
import type { Entries, Entry } from "./trimsFormat";

// What is remembered of each recording, and what a change makes of it. Nothing
// here changes what it is given. trims.ts keeps the entries and saves them.

/** A file as it is now: its modified time and size. */
export type Stamp = Pick<Entry, "m" | "z">;

/** Something to remember of a recording: its selection, or its mix. */
export type Part = Omit<Entry, keyof Stamp>;

/** What a recording opens with. */
export type Remembered = Pick<RecordingInfo, "trim" | "levels" | "mono" | "effects">;

/** True when `entry` was remembered of the file that is `now` at its path. */
export const isOf = (entry: Entry, now: Stamp): boolean => entry.m === now.m && entry.z === now.z;

export function remembered(entry: Entry): Remembered {
  const trim = entry.s !== undefined && entry.e !== undefined ? { start: entry.s, end: entry.e } : undefined;
  return { trim, levels: entry.db, mono: entry.mono, effects: entry.fx };
}

/**
 * `all` with `part` remembered of `recording`, which is the file `now`. The
 * rest of what is remembered of that file stays. What was remembered of another
 * file at the same path does not.
 */
export function withPart(all: Entries, recording: string, now: Stamp, part: Part): Entries {
  const old = all[recording];
  return { ...all, [recording]: { ...(old && isOf(old, now) ? old : undefined), ...part, ...now } };
}

/** `all` with no selection for `recording`. Its mix stays. It is `all` itself when there was no selection. */
export function withoutTrim(all: Entries, recording: string): Entries {
  const old = all[recording];
  if (old?.s === undefined && old?.e === undefined) return all;
  const { s: _s, e: _e, ...rest } = old;
  // With nothing else remembered of it, the recording needs no entry.
  const none = rest.db === undefined && rest.mono === undefined && rest.fx === undefined;
  return none ? withoutEntries(all, [recording]) : { ...all, [recording]: rest };
}

/** `all` without the entries for `recordings`. It is `all` itself when it has none of them. */
export function withoutEntries(all: Entries, recordings: readonly string[]): Entries {
  const gone = new Set(recordings.filter((recording) => recording in all));
  if (gone.size === 0) return all;
  return Object.fromEntries(Object.entries(all).filter(([recording]) => !gone.has(recording)));
}
