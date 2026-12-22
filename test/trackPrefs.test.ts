// What is remembered about the mix: docs/editor.md, "Audio".

import assert from "node:assert/strict";
import { test } from "node:test";
import { rememberTrack, resolveTrackSettings, type TrackPrefs } from "../src/renderer/src/lib/trackPrefs.ts";
import type { AudioTrackInfo } from "../src/shared/types.ts";

const track = (index: number, mic = false): AudioTrackInfo => ({
  index,
  name: mic ? "Microphone" : "System audio",
  hint: `Track ${index + 1}`,
  channels: 2,
  mic,
});

/** ShadowPlay's pair: the game's audio, then the microphone. */
const PAIR = [track(0), track(1, true)];
const NOTHING: TrackPrefs = { tracks: [] };

test("with nothing remembered, every track is at 0 dB and only the microphone is in mono", () => {
  assert.deepEqual(resolveTrackSettings(PAIR, NOTHING), [
    { db: 0, mono: false },
    { db: 0, mono: true },
  ]);
});

test("a level is remembered for its place among the tracks, and the places before it stay at 0 dB", () => {
  const prefs = rememberTrack(NOTHING, 1, { db: 3 });
  assert.deepEqual(prefs.tracks, [{ db: 0 }, { db: 3 }]);
  assert.deepEqual(
    resolveTrackSettings(PAIR, prefs).map((s) => s.db),
    [0, 3],
  );
  // A recording with one track takes the first place's level.
  assert.deepEqual(resolveTrackSettings([track(0)], rememberTrack(prefs, 0, { db: -6 })), [{ db: -6, mono: false }]);
});

test("a level that is changed leaves the other levels and every mono choice as they were", () => {
  const before = rememberTrack(rememberTrack(NOTHING, 0, { db: -6 }), 1, { mono: false });
  const after = rememberTrack(before, 1, { db: 3 });
  assert.deepEqual(after.tracks, [{ db: -6 }, { db: 3 }]);
  assert.deepEqual(after.monoChoice, before.monoChoice);
});

test("a mono choice made by hand overrides what the microphone would get", () => {
  const off = rememberTrack(NOTHING, 1, { mono: false });
  assert.deepEqual(
    resolveTrackSettings(PAIR, off).map((s) => s.mono),
    [false, false],
  );
  const on = rememberTrack(NOTHING, 0, { mono: true });
  assert.deepEqual(
    resolveTrackSettings(PAIR, on).map((s) => s.mono),
    [true, true],
  );
});

test("a mono choice for one track leaves the tracks before it unchosen", () => {
  const prefs = rememberTrack(NOTHING, 1, { mono: false });
  assert.deepEqual(prefs.monoChoice, [null, false]);
  // The first track is still free to follow what it is.
  assert.equal(resolveTrackSettings([track(0, true), track(1)], prefs)[0]!.mono, true);
});

test("remembering changes nothing it was given", () => {
  const before: TrackPrefs = { tracks: [{ db: -6 }], monoChoice: [true] };
  const copy = structuredClone(before);
  rememberTrack(before, 0, { db: 3, mono: false });
  assert.deepEqual(before, copy);
});
