import fs from "node:fs";
import { z } from "zod";
import type { Trim } from "@shared/types";
import { jsonWriter, userFile } from "./jsonFile";
import { isInside } from "./library";
import { loadVersioned, serialize, type Format } from "./versioned";

// The selection last made on each recording. It stays after an export, so the
// next clip cut from the recording starts from it. Each entry remembers the
// file's mtime and size, so a different file that later takes the same path
// does not inherit a selection made for another recording.

const entrySchema = z.object({ s: z.number(), e: z.number(), m: z.number(), z: z.number() });
type Entry = z.infer<typeof entrySchema>;

/** By the recording's path. Never changed in place: a change makes a new one. */
type Trims = Readonly<Record<string, Entry>>;

interface Saved {
  /** The key is `clips` because that is what the file has always called it. */
  clips: Trims;
}

const FILE = "trims.json";

const FORMAT: Format<Saved> = {
  version: 2,
  steps: {
    // Version 1 was the entries alone, with nowhere to put a version.
    1: (clips) => ({ clips }),
  },
  schema: z.object({
    clips: z
      .record(z.string(), z.unknown())
      .catch({})
      // An entry that does not fit is dropped by itself. Its recording opens untrimmed.
      .transform((all) => {
        const clips: Record<string, Entry> = {};
        for (const [clip, saved] of Object.entries(all)) {
          const entry = entrySchema.safeParse(saved);
          if (entry.success) clips[clip] = entry.data;
        }
        return clips;
      }),
  }),
  fallback: () => ({ clips: {} }),
};

/** `all` with `entry` for `recording`. */
const withTrim = (all: Trims, recording: string, entry: Entry): Trims => ({ ...all, [recording]: entry });

/** `all` without the entries for `recordings`. It is `all` itself when it has none of them. */
function withoutTrims(all: Trims, recordings: readonly string[]): Trims {
  const gone = new Set(recordings.filter((recording) => recording in all));
  if (gone.size === 0) return all;
  return Object.fromEntries(Object.entries(all).filter(([recording]) => !gone.has(recording)));
}

/** The one thing here that changes, and only `update` changes it. Null until the file has been read. */
let trims: Trims | null = null;
const writer = jsonWriter(FILE, () => serialize(FORMAT, { clips: load() }));

export const flushTrims = writer.flush;

function load(): Trims {
  trims ??= loadVersioned(userFile(FILE), FORMAT).clips;
  return trims;
}

/** Replaces the trims with what `change` makes of them as they are now, and saves them if that is anything new. */
function update(change: (all: Trims) => Trims): void {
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
async function stamp(recording: string): Promise<Pick<Entry, "m" | "z"> | null | undefined> {
  try {
    const st = await fs.promises.stat(recording);
    return { m: st.mtimeMs, z: st.size };
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT" ? null : undefined;
  }
}

export async function getTrim(recording: string): Promise<Trim | undefined> {
  const entry = load()[recording];
  if (!entry) return undefined;
  const now = await stamp(recording);
  if (now === undefined) return undefined;
  if (now?.m === entry.m && now.z === entry.z) return { start: entry.s, end: entry.e };
  // The recording is gone, or another file has taken its path.
  update((all) => withoutTrims(all, [recording]));
  return undefined;
}

/** `null` means the whole recording is selected again, which needs no entry. */
export async function setTrim(recording: string, trim: Trim | null): Promise<void> {
  if (!trim) return update((all) => withoutTrims(all, [recording]));
  const { start, end } = trim;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) return;
  const now = await stamp(recording);
  if (!now) return;
  update((all) => withTrim(all, recording, { s: start, e: end, ...now }));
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
    withoutTrims(
      all,
      missing.filter((_, i) => stamps[i] === null),
    ),
  );
}
