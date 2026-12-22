import { fileKey, type ClipOrigin, type VideoFile } from "@shared/types";
import { jsonCache } from "./jsonFile";
import { oneAtATime, pool } from "./pool";
import { clipOrigin } from "./probe";

// Where a clip came from is written in the clip's own tags, and nowhere else.
// Reading them takes an ffprobe run per file, so the answers are cached here,
// keyed by path + mtime + size: a scan only probes the clips it has not seen.
// The cache can be deleted at any time. The next scan reads the tags again.

const CONCURRENCY = 4;

const cache = jsonCache<ClipOrigin>("clip-origins.json");
const reading = oneAtATime<ClipOrigin>();
const inTurn = pool(CONCURRENCY);

export const flushOrigins = cache.flush;

export function originOf(file: VideoFile): Promise<ClipOrigin> {
  const key = fileKey(file);
  const known = cache.get(key);
  if (known) return Promise.resolve(known);
  return reading(key, async () => {
    const origin = await inTurn(() => clipOrigin(file.path));
    cache.set(key, origin);
    return origin;
  });
}

/**
 * Drops the entries a whole scan has not just used, so files that are gone do
 * not pile up. Only files that `scanned` covers are dropped: the entries of
 * another library folder wait for the user to go back to it.
 */
export function keepOrigins(keys: Set<string>, scanned: (path: string) => boolean): void {
  cache.keepOnly((key) => keys.has(key) || !scanned(key.slice(0, key.indexOf("|"))));
}
