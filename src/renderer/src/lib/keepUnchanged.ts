import type { Clip, Game, Library, Recording, VideoFile } from "@shared/types";

// A scan arrives as all new objects, even for files that have not changed. The
// pages hold a memoised card for every file, and a card is skipped only when
// it is handed the very object it had before. So what a scan did not change is
// given back as the object the last scan made.

const sameFile = (a: VideoFile, b: VideoFile): boolean => a.mtimeMs === b.mtimeMs && a.size === b.size;

const sameClip = (a: Clip, b: Clip): boolean =>
  sameFile(a, b) &&
  a.source === b.source &&
  a.recording === b.recording &&
  a.range?.start === b.range?.start &&
  a.range?.end === b.range?.end;

/** `next`, with the old object wherever `same` says nothing changed, and the old list when that is true of all of it. */
function keepList<T>(prev: T[], next: T[], keyOf: (item: T) => string, same: (a: T, b: T) => boolean): T[] {
  const old = new Map(prev.map((item) => [keyOf(item), item]));
  const kept = next.map((item) => {
    const before = old.get(keyOf(item));
    return before && same(before, item) ? before : item;
  });
  return kept.length === prev.length && kept.every((item, i) => item === prev[i]) ? prev : kept;
}

const pathOf = (file: VideoFile): string => file.path;

function sameGame(a: Game, b: Game): boolean {
  return a.recordings === b.recordings && a.clips === b.clips && a.latestMs === b.latestMs;
}

/**
 * A new scan with everything it did not change taken from the scan before it:
 * each file, each game, and the library itself when nothing changed at all.
 */
export function keepUnchanged(prev: Library | null, next: Library | null): Library | null {
  if (!prev || !next || prev.root !== next.root) return next;
  const before = new Map(prev.games.map((g) => [g.name, g]));
  const games = next.games.map((g): Game => {
    const old = before.get(g.name);
    if (!old) return g;
    const recordings = keepList<Recording>(old.recordings, g.recordings, pathOf, sameFile);
    const clips = keepList<Clip>(old.clips, g.clips, pathOf, sameClip);
    return { name: g.name, recordings, clips, latestMs: g.latestMs };
  });
  const kept = keepList(prev.games, games, (g) => g.name, sameGame);
  return kept === prev.games ? prev : { root: next.root, games: kept };
}
