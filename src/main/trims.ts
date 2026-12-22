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

interface Saved {
  /** By the recording's path. The key is `clips` because that is what the file has always called it. */
  clips: Record<string, Entry>;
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
        const clips: Saved["clips"] = {};
        for (const [clip, saved] of Object.entries(all)) {
          const entry = entrySchema.safeParse(saved);
          if (entry.success) clips[clip] = entry.data;
        }
        return clips;
      }),
  }),
  fallback: () => ({ clips: {} }),
};

let trims: Saved["clips"] | null = null;
const writer = jsonWriter(FILE, () => serialize(FORMAT, { clips: trims ?? {} }));

export const flushTrims = writer.flush;

function load(): Saved["clips"] {
  trims ??= loadVersioned(userFile(FILE), FORMAT).clips;
  return trims;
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
  forgetTrim(recording);
  return undefined;
}

/** `null` means the whole recording is selected again, which needs no entry. */
export async function setTrim(recording: string, trim: Trim | null): Promise<void> {
  if (!trim) return forgetTrim(recording);
  const { start, end } = trim;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) return;
  const now = await stamp(recording);
  if (!now) return;
  load()[recording] = { s: start, e: end, ...now };
  writer.schedule();
}

function forgetTrim(recording: string): void {
  const all = load();
  if (!(recording in all)) return;
  delete all[recording];
  writer.schedule();
}

/**
 * Drops entries for recordings that have left the library under `root`. A scan
 * also leaves out what it could not read at that moment, so a recording missing
 * from `recordings` only loses its entry once its file is confirmed gone.
 */
export async function pruneTrims(root: string, recordings: Set<string>): Promise<void> {
  const missing = Object.keys(load()).filter((p) => isInside(root, p) && !recordings.has(p));
  const stamps = await Promise.all(missing.map(stamp));
  missing.forEach((p, i) => {
    if (stamps[i] === null) forgetTrim(p);
  });
}
