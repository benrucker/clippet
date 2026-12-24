// What is remembered about the mix: docs/editor.md, "Audio".

import assert from "node:assert/strict";
import { test } from "node:test";
import { rememberMix, resolveTrackSettings, type TrackPrefs } from "../src/renderer/src/lib/trackPrefs.ts";
import type { AudioTrackInfo, TrackEffects, TrackSetting } from "../src/shared/types.ts";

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

/** A mix of the pair: the game's level and mono toggle, then the microphone's, and whether the microphone's Dehum is in. */
const mix = (game: [number, boolean], mic: [number, boolean], dehum = false): TrackSetting[] => [
  { db: game[0], mono: game[1], effects: {} },
  { db: mic[0], mono: mic[1], effects: { dehum } },
];
/** Three mixes that differ in every level and every toggle that can tell them apart. */
const QUIET = mix([-6, true], [3, false], true);
const LOUD = mix([6, false], [-3, true]);
const OWN = mix([1, true], [2, true]);
/** A mix as a recording's own, the way reading the recording gives it. */
const own = (settings: TrackSetting[]): { levels: number[]; mono: boolean[]; effects: TrackEffects[] } => ({
  levels: settings.map((s) => s.db),
  mono: settings.map((s) => s.mono),
  effects: settings.map((s) => s.effects),
});
/** A recording with the microphone first, and what its tracks start at. */
const MIC_FIRST = [track(0, true), track(1)];
const micFirst = (mic: [number, boolean], game: [number, boolean], dehum = false): TrackSetting[] => [
  { db: mic[0], mono: mic[1], effects: { dehum } },
  { db: game[0], mono: game[1], effects: {} },
];

test("with nothing remembered, every track is at 0 dB, only the microphone is in mono and Dehum is out", () => {
  assert.deepEqual(resolveTrackSettings(PAIR, NOTHING, "Hades"), mix([0, false], [0, true]));
});

test("a recording opens with the mix last set on it, whatever its game and the others have", () => {
  const prefs = rememberMix(rememberMix(NOTHING, "Hades", QUIET), "Rocket League", LOUD);
  assert.deepEqual(resolveTrackSettings(PAIR, prefs, "Hades", own(OWN)), OWN);
  assert.deepEqual(resolveTrackSettings(PAIR, prefs, "Rocket League", own(OWN)), OWN);
});

test("a recording with no mix of its own opens with the one last set in its game", () => {
  const hades = rememberMix(NOTHING, "Hades", QUIET);
  const both = rememberMix(hades, "Rocket League", LOUD);
  assert.deepEqual(resolveTrackSettings(PAIR, both, "Hades"), QUIET);
  assert.deepEqual(resolveTrackSettings(PAIR, both, "Rocket League"), LOUD);
  // The game's mix is the last one set in it.
  assert.deepEqual(resolveTrackSettings(PAIR, rememberMix(both, "Hades", OWN), "Hades"), OWN);
});

test("a game where no mix has been set opens with the one last set in any game", () => {
  const hades = rememberMix(NOTHING, "Hades", QUIET);
  assert.deepEqual(resolveTrackSettings(PAIR, hades, "Celeste"), QUIET);
  assert.deepEqual(resolveTrackSettings(PAIR, rememberMix(hades, "Rocket League", LOUD), "Celeste"), LOUD);
});

test("the mix saved before games had their own is where every game starts", () => {
  const saved: TrackPrefs = { tracks: [{ db: 9.7 }, { db: 12 }], monoChoice: [true, false] };
  assert.deepEqual(resolveTrackSettings(PAIR, saved, "Hades"), mix([9.7, true], [12, false]));
});

test("a track with no toggle remembered follows what it is, and its level is remembered all the same", () => {
  // As saved before the toggles were part of a recording's mix, or with only the second one ever set.
  const levelsOnly = { levels: [-6, 3] };
  assert.deepEqual(resolveTrackSettings(PAIR, NOTHING, "Hades", levelsOnly), mix([-6, false], [3, true]));
  const second: TrackPrefs = { tracks: [], monoChoice: [null, false] };
  assert.deepEqual(resolveTrackSettings(MIC_FIRST, second, "Hades"), micFirst([0, true], [0, false]));
});

test("only the microphone takes a Dehum toggle, whatever was set in its position", () => {
  const all: TrackPrefs = { tracks: [], effectsChoice: [{ dehum: true }, { dehum: true }] };
  assert.deepEqual(resolveTrackSettings(PAIR, all, "Hades"), mix([0, false], [0, true], true));
  // A recording with the microphone first: the second track has no toggle to take.
  assert.deepEqual(resolveTrackSettings(MIC_FIRST, all, "Hades"), micFirst([0, true], [0, false], true));
  // Remembered from before the toggle was part of a mix, a recording's own mix leaves the filter out.
  const before = { levels: [-6, 3], mono: [true, false] };
  assert.deepEqual(resolveTrackSettings(PAIR, NOTHING, "Hades", before), mix([-6, true], [3, false]));
});

test("a recording with fewer tracks leaves the mix of the positions it does not have", () => {
  const pair = rememberMix(NOTHING, "Hades", QUIET);
  const one = rememberMix(pair, "Hades", [{ db: -9, mono: false, effects: {} }]);
  assert.deepEqual(one.tracks, [{ db: -9 }, { db: 3 }]);
  assert.deepEqual(one.monoChoice, [false, false]);
  assert.deepEqual(one.effectsChoice, [{}, { dehum: true }]);
  assert.deepEqual(one.gameTracks, { Hades: [{ db: -9 }, { db: 3 }] });
  assert.deepEqual(one.gameMonoChoice, { Hades: [false, false] });
  assert.deepEqual(one.gameEffectsChoice, { Hades: [{}, { dehum: true }] });
  // And one with more tracks than were ever set takes the rest from the next place that has them.
  const short = rememberMix(rememberMix(NOTHING, "Rocket League", LOUD), "Hades", [
    { db: -9, mono: true, effects: {} },
  ]);
  assert.deepEqual(resolveTrackSettings(PAIR, short, "Hades"), mix([-9, true], [-3, true]));
  assert.deepEqual(
    resolveTrackSettings(PAIR, short, "Hades", { levels: [5], mono: [false] }),
    mix([5, false], [-3, true]),
  );
});

test("a track without an effect leaves what is remembered of it in that position", () => {
  // The microphone is second, with its Dehum in. Then a mix is set where the microphone is first, with it out.
  const pair = rememberMix(NOTHING, "Hades", QUIET);
  const swapped = rememberMix(pair, "Hades", micFirst([0, true], [0, false]));
  assert.deepEqual(swapped.effectsChoice, [{ dehum: false }, { dehum: true }]);
  assert.deepEqual(resolveTrackSettings(PAIR, swapped, "Hades")[1]?.effects, { dehum: true });
});

test("remembering changes nothing it was given", () => {
  const before = rememberMix(NOTHING, "Hades", QUIET);
  const copy = structuredClone(before);
  rememberMix(before, "Hades", LOUD);
  rememberMix(before, "Rocket League", OWN);
  assert.deepEqual(before, copy);
});
