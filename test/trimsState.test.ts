// What is remembered of a recording: docs/editor.md, "Audio" and "Trimming".

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Entries } from "../src/main/trimsFormat.ts";
import { isOf, remembered, withoutEntries, withoutTrim, withPart } from "../src/main/trimsState.ts";

const RUN = "D:\\Clips\\Hades\\run.mp4";
const BOSS = "D:\\Clips\\Hades\\boss.mp4";
/** The file at a path, and another that has since taken its place. */
const FILE = { m: 1763762445000, z: 1048576 };
const OTHER = { m: 1763848845000, z: 2097152 };
const NOTHING: Entries = {};
/** A mix: the game down 6 dB and in mono, the microphone up 3 dB, out of mono and with its Dehum in. */
const MIX = { db: [-6, 3], mono: [true, false], fx: [{}, { dehum: true }] };
/** `MIX` as a recording opens with it. */
const OPENS = { levels: MIX.db, mono: MIX.mono, effects: MIX.fx };
/** `RUN` trimmed to 5 s to 10 s, with its mix changed. */
const BOTH = withPart(withPart(NOTHING, RUN, FILE, { s: 5, e: 10 }), RUN, FILE, MIX);

/** What `all` remembers of `recording`, which it has an entry for. */
function of(all: Entries, recording: string): ReturnType<typeof remembered> {
  const entry = all[recording];
  assert.ok(entry);
  return remembered(entry);
}

test("a selection and the mix are remembered of the same recording, and neither replaces the other", () => {
  const trimmed = withPart(NOTHING, RUN, FILE, { s: 5, e: 10 });
  assert.deepEqual(of(trimmed, RUN), {
    trim: { start: 5, end: 10 },
    levels: undefined,
    mono: undefined,
    effects: undefined,
  });

  const both = withPart(trimmed, RUN, FILE, MIX);
  assert.deepEqual(of(both, RUN), { trim: { start: 5, end: 10 }, ...OPENS });

  const moved = withPart(both, RUN, FILE, { s: 2, e: 8 });
  assert.deepEqual(of(moved, RUN), { trim: { start: 2, end: 8 }, ...OPENS });
});

test("a mix is remembered of a recording that is not trimmed", () => {
  const all = withPart(NOTHING, RUN, FILE, MIX);
  assert.deepEqual(all, { [RUN]: { ...FILE, ...MIX } });
  assert.deepEqual(of(all, RUN), { trim: undefined, ...OPENS });
});

test("levels remembered before the toggles were are still the recording's own", () => {
  const before = { trim: undefined, levels: [-6, 3], mono: undefined, effects: undefined };
  assert.deepEqual(remembered({ ...FILE, db: [-6, 3] }), before);
  // And so is a mix remembered before effects were part of one.
  assert.deepEqual(remembered({ ...FILE, db: [-6, 3], mono: [true, false] }), { ...before, mono: [true, false] });
});

test("what was remembered of another file at the same path is forgotten", () => {
  const entry = { ...FILE, s: 5, e: 10 };
  assert.equal(isOf(entry, FILE), true);
  assert.equal(isOf(entry, OTHER), false);
  const flat = { db: [0, 0], mono: [false, false], fx: [{}, { dehum: false }] };
  assert.deepEqual(withPart(BOTH, RUN, OTHER, flat), { [RUN]: { ...OTHER, ...flat } });
  assert.deepEqual(withPart(BOTH, RUN, OTHER, { s: 1, e: 2 }), { [RUN]: { ...OTHER, s: 1, e: 2 } });
});

test("selecting the whole recording again forgets the selection and keeps the mix", () => {
  const whole = withoutTrim(BOTH, RUN);
  assert.deepEqual(whole, { [RUN]: { ...FILE, ...MIX } });
  // With nothing left to forget, nothing changes, so nothing is saved.
  assert.equal(withoutTrim(whole, RUN), whole);
  assert.equal(withoutTrim(whole, BOSS), whole);
});

test("a recording with nothing left to remember has no entry", () => {
  const trimmed = withPart(NOTHING, RUN, FILE, { s: 5, e: 10 });
  assert.deepEqual(withoutTrim(trimmed, RUN), {});
});

test("recordings that are gone lose their entries, and the others keep theirs", () => {
  const all = withPart(withPart(NOTHING, RUN, FILE, { s: 5, e: 10 }), BOSS, OTHER, MIX);
  assert.deepEqual(withoutEntries(all, [RUN]), { [BOSS]: { ...OTHER, ...MIX } });
  assert.equal(withoutEntries(all, []), all);
  assert.equal(withoutEntries(all, ["D:\\Clips\\Hades\\gone.mp4"]), all);
});

test("a change makes new entries and leaves the ones it was given", () => {
  const before = withPart(NOTHING, RUN, FILE, { s: 5, e: 10 });
  const copy = structuredClone(before);
  withPart(before, RUN, FILE, MIX);
  withoutTrim(before, RUN);
  withoutEntries(before, [RUN]);
  assert.deepEqual(before, copy);
});
