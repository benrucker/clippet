// What a scan did not change is handed back as the very object the scan before
// it made. The pages skip a card only when it is given the object it had, so
// this is what keeps a rescan from re-rendering a library of cards.

import assert from "node:assert/strict";
import { test } from "node:test";
import { keepUnchanged } from "../src/renderer/src/lib/keepUnchanged.ts";
import type { Clip, Game, Library, Recording } from "../src/shared/types.ts";

const recording = (path: string, mtimeMs = 1000, size = 10): Recording => ({ path, name: path, mtimeMs, size });

const clip = (path: string, from: string | null = "a.mp4", start = 5): Clip => ({
  ...recording(path),
  source: from,
  range: { start, end: 10 },
  recording: from,
});

const game = (name: string, recordings: Recording[], clips: Clip[] = []): Game => ({
  name,
  recordings,
  clips,
  latestMs: recordings[0]?.mtimeMs ?? 0,
});

/** A scan of two games. Every call makes all new objects, as a scan does. */
const scan = (): Library => ({
  root: "root",
  games: [
    game("Rocket League", [recording("a.mp4"), recording("b.mp4")], [clip("c.mp4")]),
    game("Valorant", [recording("v.mp4")]),
  ],
});

test("a scan that changed nothing gives back the library it had", () => {
  const before = scan();
  assert.equal(keepUnchanged(before, scan()), before);
});

test("the first scan, and no scan at all, are given back as they are", () => {
  const first = scan();
  assert.equal(keepUnchanged(null, first), first);
  assert.equal(keepUnchanged(first, null), null);
});

test("a scan of another folder keeps nothing", () => {
  const next = { ...scan(), root: "elsewhere" };
  assert.equal(keepUnchanged(scan(), next), next);
});

test("a file that changed is new, and every other file and game is the one it was", () => {
  const before = scan();
  const next = scan();
  next.games[0]!.recordings[1] = recording("b.mp4", 2000);
  const kept = keepUnchanged(before, next)!;

  assert.notEqual(kept, before);
  assert.equal(kept.games[1], before.games[1]);
  const [rocket] = kept.games;
  assert.notEqual(rocket, before.games[0]);
  assert.equal(rocket!.recordings[0], before.games[0]!.recordings[0]);
  assert.equal(rocket!.recordings[1]!.mtimeMs, 2000);
  assert.equal(rocket!.clips, before.games[0]!.clips);
});

test("a file that was added or taken away leaves the others as they were", () => {
  const before = scan();
  const added = scan();
  added.games[0]!.recordings.unshift(recording("new.mp4"));
  const withAdded = keepUnchanged(before, added)!;
  assert.deepEqual(
    withAdded.games[0]!.recordings.map((r) => r.path),
    ["new.mp4", "a.mp4", "b.mp4"],
  );
  assert.equal(withAdded.games[0]!.recordings[1], before.games[0]!.recordings[0]);

  const removed = scan();
  removed.games[0]!.recordings.pop();
  const withRemoved = keepUnchanged(before, removed)!;
  assert.equal(withRemoved.games[0]!.recordings.length, 1);
  assert.equal(withRemoved.games[0]!.recordings[0], before.games[0]!.recordings[0]);
});

test("a clip is new when what it says of where it came from has changed, though its file has not", () => {
  const before = scan();
  for (const changed of [clip("c.mp4", null), clip("c.mp4", "b.mp4"), clip("c.mp4", "a.mp4", 6)]) {
    const next = scan();
    next.games[0]!.clips[0] = changed;
    const kept = keepUnchanged(before, next)!;
    assert.equal(kept.games[0]!.clips[0], changed);
    assert.equal(kept.games[0]!.recordings, before.games[0]!.recordings);
  }
});

test("games in another order are a new list of the games it had", () => {
  const before = scan();
  const next = scan();
  next.games.reverse();
  const kept = keepUnchanged(before, next)!;
  assert.notEqual(kept, before);
  assert.equal(kept.games[0], before.games[1]);
  assert.equal(kept.games[1], before.games[0]);
});

test("a game that is new is given as the scan made it", () => {
  const before = scan();
  const next = scan();
  const fresh = game("Overwatch", [recording("o.mp4")]);
  next.games.push(fresh);
  const kept = keepUnchanged(before, next)!;
  assert.equal(kept.games[2], fresh);
  assert.equal(kept.games[0], before.games[0]);
});
