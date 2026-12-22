// The rules of the selection: docs/editor.md, "Trimming" and "Keyboard".

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dragIn,
  dragOut,
  isWholeClip,
  markIn,
  markOut,
  MIN_SELECTION,
  restoreTrim,
} from "../src/renderer/src/lib/selection.ts";

/** A recording of 12 seconds, with 2 s to 8 s selected. */
const DURATION = 12;
const TRIM = { start: 2, end: 8 };

test("a recording with nothing saved opens with all of it selected", () => {
  assert.deepEqual(restoreTrim(undefined, DURATION), { start: 0, end: DURATION });
  assert.equal(isWholeClip(restoreTrim(undefined, DURATION), DURATION), true);
});

test("a saved selection is restored as it was", () => {
  assert.deepEqual(restoreTrim(TRIM, DURATION), TRIM);
  assert.equal(isWholeClip(TRIM, DURATION), false);
});

test("a saved selection that runs past the end of the recording is fitted to it", () => {
  assert.deepEqual(restoreTrim({ start: 2, end: 20 }, DURATION), { start: 2, end: DURATION });
  // One that starts past the end keeps the shortest selection there is, at the end.
  assert.deepEqual(restoreTrim({ start: 15, end: 20 }, DURATION), {
    start: DURATION - MIN_SELECTION,
    end: DURATION,
  });
});

test("a selection within a millisecond of both ends counts as the whole recording", () => {
  assert.equal(isWholeClip({ start: 0.0005, end: DURATION - 0.0005 }, DURATION), true);
  assert.equal(isWholeClip({ start: 0.01, end: DURATION }, DURATION), false);
  assert.equal(isWholeClip({ start: 0, end: DURATION - 0.01 }, DURATION), false);
});

test("set start moves the start and leaves the end", () => {
  assert.deepEqual(markIn(TRIM, 5, DURATION), { start: 5, end: 8 });
  assert.deepEqual(markIn(TRIM, 0, DURATION), { start: 0, end: 8 });
});

test("set start at or past the end selects from there to the end of the recording", () => {
  assert.deepEqual(markIn(TRIM, 9, DURATION), { start: 9, end: DURATION });
  assert.deepEqual(markIn(TRIM, 8, DURATION), { start: 8, end: DURATION });
  // Too close to the end to leave a selection before it.
  assert.deepEqual(markIn(TRIM, 7.95, DURATION), { start: 7.95, end: DURATION });
});

test("set start at the very end of the recording leaves the shortest selection", () => {
  assert.deepEqual(markIn(TRIM, DURATION, DURATION), { start: DURATION - MIN_SELECTION, end: DURATION });
});

test("set end moves the end and leaves the start", () => {
  assert.deepEqual(markOut(TRIM, 5), { start: 2, end: 5 });
  assert.deepEqual(markOut(TRIM, DURATION), { start: 2, end: DURATION });
});

test("set end at or before the start selects from the start of the recording to there", () => {
  assert.deepEqual(markOut(TRIM, 1), { start: 0, end: 1 });
  assert.deepEqual(markOut(TRIM, 2), { start: 0, end: 2 });
  // Too close to the start to leave a selection after it.
  assert.deepEqual(markOut(TRIM, 2.05), { start: 0, end: 2.05 });
});

test("set end at the very start of the recording leaves the shortest selection", () => {
  assert.deepEqual(markOut(TRIM, 0), { start: 0, end: MIN_SELECTION });
});

test("dragging the start handle moves the start and never the end", () => {
  assert.deepEqual(dragIn(TRIM, 5), { start: 5, end: 8 });
  assert.deepEqual(dragIn(TRIM, 0.5), { start: 0.5, end: 8 });
});

test("the start handle stops at the start of the recording, and short of the end handle", () => {
  assert.deepEqual(dragIn(TRIM, -3), { start: 0, end: 8 });
  assert.deepEqual(dragIn(TRIM, 8), { start: 8 - MIN_SELECTION, end: 8 });
  assert.deepEqual(dragIn(TRIM, 11), { start: 8 - MIN_SELECTION, end: 8 });
});

test("dragging the end handle moves the end and never the start", () => {
  assert.deepEqual(dragOut(TRIM, 5, DURATION), { start: 2, end: 5 });
  assert.deepEqual(dragOut(TRIM, 11.5, DURATION), { start: 2, end: 11.5 });
});

test("the end handle stops at the end of the recording, and short of the start handle", () => {
  assert.deepEqual(dragOut(TRIM, 15, DURATION), { start: 2, end: DURATION });
  assert.deepEqual(dragOut(TRIM, 2, DURATION), { start: 2, end: 2 + MIN_SELECTION });
  assert.deepEqual(dragOut(TRIM, 0, DURATION), { start: 2, end: 2 + MIN_SELECTION });
});

test("a handle dragged from one end of the timeline to the other never crosses the one it faces", () => {
  const places = Array.from({ length: 121 }, (_, n) => n / 10 - 0.05);
  for (const at of places) {
    const moved = [dragIn(TRIM, at), dragOut(TRIM, at, DURATION)];
    for (const { start, end } of moved) {
      assert.ok(start >= 0 && end <= DURATION, `${at} left the recording`);
      assert.ok(end - start >= MIN_SELECTION - 1e-9, `${at} made a selection of ${end - start} s`);
    }
  }
});
