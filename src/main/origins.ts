import fs from "node:fs";
import { fileKey, type ClipOrigin, type VideoFile } from "@shared/types";
import { jsonWriter, userFile } from "./jsonFile";
import { pool } from "./pool";
import { clipOrigin } from "./probe";
import { isRecord } from "./versioned";

// Where a clip came from is written in the clip's own tags, and nowhere else.
// Reading them takes an ffprobe run per file, so the answers are cached here,
// keyed by path + mtime + size: a scan only probes the clips it has not seen.
// The cache can be deleted at any time. The next scan reads the tags again.

const FILE = "clip-origins.json";
const CONCURRENCY = 4;

let cache: Record<string, ClipOrigin> | null = null;
const writer = jsonWriter(FILE, () => JSON.stringify(cache ?? {}));
const inflight = new Map<string, Promise<ClipOrigin>>();
const inTurn = pool(CONCURRENCY);

export const flushOrigins = writer.flush;

function load(): Record<string, ClipOrigin> {
  if (cache) return cache;
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(userFile(FILE), "utf-8"));
    cache = isRecord(raw) ? (raw as Record<string, ClipOrigin>) : {};
  } catch {
    cache = {};
  }
  return cache;
}

export function originOf(file: VideoFile): Promise<ClipOrigin> {
  const key = fileKey(file);
  const known = load()[key];
  if (known) return Promise.resolve(known);
  let reading = inflight.get(key);
  if (!reading) {
    reading = inTurn(() => clipOrigin(file.path))
      .then((origin) => {
        load()[key] = origin;
        writer.schedule();
        return origin;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, reading);
  }
  return reading;
}

/**
 * Drops the entries a whole scan has not just used, so files that are gone do
 * not pile up. Only files that `scanned` covers are dropped: the entries of
 * another library folder wait for the user to go back to it.
 */
export function keepOrigins(keys: Set<string>, scanned: (path: string) => boolean): void {
  const all = load();
  let dropped = false;
  for (const key of Object.keys(all)) {
    if (keys.has(key) || !scanned(key.slice(0, key.indexOf("|")))) continue;
    delete all[key];
    dropped = true;
  }
  if (dropped) writer.schedule();
}
