// What a performance run makes of its measurements.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  scrollStats,
  scrollDecision,
  gaps,
  percentile,
  timing,
  frameStats,
  judge,
  numbersOf,
  outOfStep,
  restProblem,
  type Rule,
  type Verdict,
} from "../scripts/perfStats.ts";

/** When each frame began, from how long each one took. */
const timesOf = (frames: number[]): number[] => [
  0,
  ...frames.map((_, i) => frames.slice(0, i + 1).reduce((sum, ms) => sum + ms, 0)),
];

test("a frame is long when it takes more than half as long again as the display's", () => {
  assert.deepEqual(frameStats(timesOf([10, 10, 14, 16, 10, 10, 30]), 10), { longFrames: 2, medianMs: 10 });
});

test("no frames at all make no statistics, and no error", () => {
  assert.deepEqual(frameStats([], 10), { longFrames: 0, medianMs: 0 });
  assert.deepEqual(frameStats([5], 10), { longFrames: 0, medianMs: 0 });
});

const DISPLAY_MS = 1000 / 180;
const REST = { longFrames: 0, medianMs: 5.6 };

test("a page in step with the display, on an idle machine, can be measured", () => {
  assert.equal(restProblem(REST, DISPLAY_MS), null);
});

test("a page that paints at another pace than the display is out of step", () => {
  // What asleep displays do: a 7 ms timer, whatever the display's refresh rate is.
  assert.equal(restProblem({ ...REST, medianMs: 7 }, DISPLAY_MS)?.kind, "out of step");
  assert.equal(outOfStep({ ...REST, medianMs: 7 }, DISPLAY_MS)?.kind, "out of step");
});

test("long frames with nothing going on mean the machine is busy", () => {
  assert.equal(restProblem({ ...REST, longFrames: 2 }, DISPLAY_MS), null);
  assert.equal(restProblem({ ...REST, longFrames: 3 }, DISPLAY_MS)?.kind, "busy");
});

test("long frames while something is measured do not put the page out of step", () => {
  assert.equal(outOfStep({ ...REST, longFrames: 100 }, DISPLAY_MS), null);
});

/** The verdict on one number, given what earlier runs made of it. */
const verdictOf = (rule: Rule, now: number | null, earlier: (number | null)[] = []): Verdict =>
  judge(
    [{ id: "n", label: "N", rule, value: now }],
    earlier.map((n) => ({ n })),
  )[0]!;
const problemOf = (...given: Parameters<typeof verdictOf>): string | null => verdictOf(...given).problem;

test("a number past its limit is a problem, whatever earlier runs made of it", () => {
  assert.equal(problemOf({ most: 2 }, 2), null);
  assert.equal(problemOf({ most: 2 }, 3), "over the limit of 2");
  assert.equal(problemOf({ most: 2 }, 3, [3, 3, 3]), "over the limit of 2");
  assert.equal(problemOf({ least: 1 }, 1), null);
  assert.equal(problemOf({ least: 1 }, 0), "under the limit of 1");
});

test("a number that could not be measured is a problem", () => {
  assert.equal(problemOf({}, null), "could not be measured");
});

const LOWER: Rule = { drift: { better: "lower", share: 0.3, atLeast: 40 } };
const HIGHER: Rule = { drift: { better: "higher", share: 0.2, atLeast: 3 } };

test("a number has got worse when it is past the usual by both the share and the least", () => {
  assert.equal(problemOf(LOWER, 190, [150, 150, 150]), null);
  assert.equal(problemOf(LOWER, 200, [150, 150, 150]), "worse than the usual 150");
  // A third worse, but by too little to count.
  assert.equal(problemOf(LOWER, 40, [30, 30, 30]), null);
  assert.equal(problemOf(HIGHER, 24, [29, 29, 29]), null);
  assert.equal(problemOf(HIGHER, 22, [29, 29, 29]), "worse than the usual 29");
});

test("getting better is never a problem", () => {
  assert.equal(problemOf(LOWER, 10, [150, 150, 150]), null);
  assert.equal(problemOf(HIGHER, 60, [29, 29, 29]), null);
});

test("fewer than three earlier runs are too few to go by", () => {
  assert.equal(problemOf(LOWER, 500, [150, 150]), null);
  assert.equal(verdictOf(LOWER, 500, [150, 150]).usual, null);
});

test("only the last five runs that have the number count, by their median", () => {
  // The first run is too old to count, and the runs without the number are passed over.
  assert.equal(verdictOf(LOWER, 150, [1000, 150, null, 150, 160, null, 170, 170]).usual, 160);
});

test("a run is kept by its numbers' ids, so a reworded label keeps its history", () => {
  const reading = { id: "drag.settleMs", label: "Drag: ms to the exact frame", rule: LOWER, value: 150 };
  assert.deepEqual(numbersOf([reading]), { "drag.settleMs": 150 });
  const reworded = { ...reading, label: "Drag: time to settle", value: 400 };
  const earlier = [numbersOf([reading]), numbersOf([reading]), numbersOf([reading])];
  assert.equal(judge([reworded], earlier)[0]!.problem, "worse than the usual 150");
});

test("tail timings use nearest rank, including the longest stall", () => {
  const samples = gaps([10, 20, 70, 72, 75]);
  assert.deepEqual(samples, [10, 50, 2, 3]);
  assert.equal(percentile(samples, 0.5), 3);
  assert.equal(percentile(samples, 0.95), 50);
  assert.equal(percentile(samples, 1), 50);
  assert.equal(
    percentile(
      Array.from({ length: 20 }, (_, i) => 20 - i),
      0.95,
    ),
    19,
  );
  assert.equal(percentile([], 1), null);
});
test("a skipped transition fails without a baseline", () => {
  assert.ok(judge([timing("ready", "Transition ready", null)], [])[0]?.problem);
});

test("a slow grid needs a display check and remains a result when idle pacing recovers", () => {
  const slow = { longFrames: 125, medianMs: 16.7 };
  const invalid = outOfStep(slow, DISPLAY_MS);
  assert.ok(invalid);
  assert.equal(scrollDecision([REST, REST], DISPLAY_MS), "keep");
  assert.equal(scrollDecision([REST, slow], DISPLAY_MS), "recheck");
  assert.equal(scrollDecision([slow, REST], DISPLAY_MS, null), "keep");
  assert.equal(scrollDecision([slow, REST], DISPLAY_MS, invalid), invalid);
});

test("over 5% long frames fails without history even when the median is fine", () => {
  for (const phase of ["cold", "warm"] as const) {
    const run = (long: number) =>
      scrollStats(phase, timesOf(Array.from({ length: 20 }, (_, i) => (i < long ? 20 : 10))), 10);
    assert.equal(run(9).stats.medianMs, 10);
    assert.equal(
      judge(run(1).readings, []).some((v) => v.problem),
      false,
    );
    assert.equal(
      judge(run(9).readings, []).some((v) => v.problem),
      true,
    );
    assert.equal(
      judge(run(0).readings, []).some((v) => v.problem),
      false,
    );
    assert.ok(judge(scrollStats(phase, [], 10).readings, []).some((v) => v.problem));
  }
});
