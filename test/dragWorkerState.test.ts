// Which frames the drag worker decodes, and in what order.
//
// Most tests here tell a story: what the page asks for, in order, and the
// moments a step that is under way sends its picture. `story` gives back what
// the worker did about it, which is all a test looks at. What the worker keeps
// in its state is its own business.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bytesToFetch,
  chunksOf,
  frameAt,
  groupOf,
  IDLE,
  reduce,
  type Effect,
  type Event,
  type ShowRequest,
  type State,
  type Step,
} from "../src/renderer/src/lib/dragWorkerState.ts";
import type { FrameTable } from "../src/renderer/src/lib/mp4.ts";
import { random } from "./random.ts";

const FRAMES = 12;
/**
 * Twelve frames, ten a second, with a key frame every four: three groups. Frame
 * n is the 10 bytes from byte 100 + 15n. The 5 bytes after each frame are
 * something else, as audio lies between the frames of a recording.
 */
const table: FrameTable = {
  codec: "avc1.640033",
  description: new Uint8Array(),
  width: 1920,
  height: 1080,
  time: Float64Array.from({ length: FRAMES }, (_, frame) => frame / 10),
  offset: Float64Array.from({ length: FRAMES }, (_, frame) => 100 + 15 * frame),
  size: new Uint32Array(FRAMES).fill(10),
  keyFrames: Uint32Array.of(0, 4, 8),
};

/** The page asks for `frame`, at a time in the middle of it. */
const show = (dragId: number, frame: number): ShowRequest => ({
  type: "show",
  dragId,
  time: (frame + 0.5) / 10,
  maxWidth: 960,
  maxHeight: 540,
});
/** The page ends the drag. */
const END = "end";
/** The step under way sends its picture. Nothing happens if no step is under way. */
const SENT = "sent";
type Action = ShowRequest | typeof END | typeof SENT;

/** An action as a test writes it. */
const written = (action: Action): string =>
  typeof action === "string" ? action.toUpperCase() : `show(${action.dragId}, ${frameAt(table, action.time)})`;

/** Stands for the bytes a step was decoded from. */
const bytesFor = (step: Step): Uint8Array => Uint8Array.of(step.group);

/** A worker as a story follows it. */
interface Followed {
  state: State;
  /** The step that has been started, and has neither been abandoned nor sent its picture. */
  underWay: Step | null;
  /** What it has done, in order, such as "decode 7", "abandon 7" and "send 7". */
  did: string[];
}

/** Does what the worker asks for, having checked that it may ask for it. */
function perform(worker: Followed, effect: Effect): Followed {
  const { step } = effect;
  if (effect.type === "abandon") {
    assert.equal(step, worker.underWay, "only the step under way is abandoned");
    return { ...worker, underWay: null, did: [...worker.did, `abandon ${step.frame}`] };
  }
  assert.equal(worker.underWay, null, "a step starts only when none is under way");
  const exactFrame = frameAt(table, step.request.time);
  assert.equal(step.group, groupOf(table, exactFrame), "a step is in the group of its request");
  assert.equal(step.keyFrame, table.keyFrames[step.group], "a step decodes from the key frame of its group");
  assert.ok(step.frame === exactFrame || step.frame === step.keyFrame, "a step shows the key frame or the exact one");
  if (effect.data) assert.deepEqual(effect.data, bytesFor(step), "the bytes at hand are those of the step's group");
  const from = effect.data ? " from bytes at hand" : "";
  return { ...worker, underWay: step, did: [...worker.did, `decode ${step.frame}${from}`] };
}

function tell(worker: Followed, event: Event): Followed {
  const { state, effects } = reduce(table, worker.state, event);
  return effects.reduce(perform, { ...worker, state });
}

function act(worker: Followed, action: Action): Followed {
  if (action === END) return tell(worker, { type: "endDrag" });
  if (action !== SENT) return tell(worker, action);
  const step = worker.underWay;
  if (!step) return worker;
  const sent = { ...worker, underWay: null, did: [...worker.did, `send ${step.frame}`] };
  return tell(sent, { type: "sent", step, data: bytesFor(step) });
}

const follow = (...actions: Action[]): Followed => actions.reduce(act, { state: IDLE, underWay: null, did: [] });

/** What a worker does when these things happen to it, in order. */
const story = (...actions: Action[]): string[] => follow(...actions).did;

test("a time is shown by the last frame that starts at or before it", () => {
  assert.equal(frameAt(table, -1), 0);
  assert.equal(frameAt(table, 0), 0);
  assert.equal(frameAt(table, 0.5), 5);
  assert.equal(frameAt(table, 0.5999), 5);
  assert.equal(frameAt(table, 99), FRAMES - 1);
});

test("a frame is in the group of the last key frame at or before it", () => {
  assert.deepEqual(
    Array.from({ length: FRAMES }, (_, frame) => groupOf(table, frame)),
    [0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2],
  );
});

test("a step decodes from its key frame up to its frame", () => {
  const step: Step = { request: show(1, 6), group: 1, keyFrame: 4, frame: 6 };
  assert.deepEqual(chunksOf(table, step), [
    { type: "key", timestamp: 400_000, at: 0, length: 10 },
    { type: "delta", timestamp: 500_000, at: 15, length: 10 },
    { type: "delta", timestamp: 600_000, at: 30, length: 10 },
  ]);
});

test("a key frame is fetched alone, and any other frame with its whole group", () => {
  const key: Step = { request: show(1, 4), group: 1, keyFrame: 4, frame: 4 };
  assert.deepEqual(bytesToFetch(table, key), { from: 160, length: 10 });
  // Frames 4 to 7: three with the 5 bytes after them, and the last.
  assert.deepEqual(bytesToFetch(table, { ...key, frame: 5 }), { from: 160, length: 55 });
  // The last group ends with the last frame.
  const last: Step = { request: show(1, 9), group: 2, keyFrame: 8, frame: 9 };
  assert.deepEqual(bytesToFetch(table, last), { from: 220, length: 55 });
});

test("every chunk of a step lies inside the bytes fetched for it", () => {
  for (let frame = 0; frame < FRAMES; frame++) {
    const step = follow(show(1, frame)).underWay;
    assert.ok(step);
    const { length } = bytesToFetch(table, step);
    for (const chunk of chunksOf(table, step)) assert.ok(chunk.at + chunk.length <= length);
  }
});

test("a drag's first picture is the exact frame, however far into its group", () => {
  assert.deepEqual(story(show(1, 7)), ["decode 7"]);
});

test("a click decodes nothing more once it is let go", () => {
  assert.deepEqual(story(show(1, 7), END, SENT), ["decode 7", "abandon 7"]);
});

test("a drag into another group shows that group's key frame, then the exact frame", () => {
  assert.deepEqual(story(show(1, 1), SENT, show(1, 10), SENT, SENT, SENT), [
    "decode 1",
    "send 1",
    "decode 8",
    "send 8",
    "decode 10",
    "send 10",
  ]);
});

test("a drag within a group goes straight to the exact frame, from the bytes at hand", () => {
  assert.deepEqual(story(show(1, 5), SENT, show(1, 6), SENT, show(1, 4), SENT), [
    "decode 5",
    "send 5",
    "decode 6 from bytes at hand",
    "send 6",
    "decode 4 from bytes at hand",
    "send 4",
  ]);
});

test("a key frame under way is finished, and the newest request is served after it", () => {
  // The drag moves on twice while frame 4 decodes.
  assert.deepEqual(story(show(1, 1), SENT, show(1, 6), show(1, 7), show(1, 10), SENT, SENT, SENT), [
    "decode 1",
    "send 1",
    "decode 4",
    "send 4",
    "decode 8",
    "send 8",
    "decode 10",
    "send 10",
  ]);
});

test("an exact frame under way is abandoned when the drag leaves its group", () => {
  assert.deepEqual(story(show(1, 5), SENT, show(1, 6), show(1, 9)), [
    "decode 5",
    "send 5",
    "decode 6 from bytes at hand",
    "abandon 6",
    "decode 8",
  ]);
});

test("an exact frame under way is finished while the drag stays in its group", () => {
  assert.deepEqual(story(show(1, 5), SENT, show(1, 6), show(1, 7), SENT, SENT), [
    "decode 5",
    "send 5",
    "decode 6 from bytes at hand",
    "send 6",
    "decode 7 from bytes at hand",
    "send 7",
  ]);
});

test("a drag whose first picture was abandoned goes on with key frames", () => {
  assert.deepEqual(story(show(1, 2), show(1, 6)), ["decode 2", "abandon 2", "decode 4"]);
});

test("nothing is decoded for a frame that is already shown", () => {
  const anotherTimeInFrame6 = { ...show(1, 6), time: 0.61 };
  assert.deepEqual(story(show(1, 6), SENT, show(1, 6), anotherTimeInFrame6), ["decode 6", "send 6"]);
});

test("a new drag abandons the last drag's step, and starts with its exact frame again", () => {
  assert.deepEqual(story(show(1, 1), SENT, show(1, 6), show(2, 10)), [
    "decode 1",
    "send 1",
    "decode 4",
    "abandon 4",
    "decode 10",
  ]);
  // Even at the frame the last drag showed, and without the bytes that drag had at hand.
  assert.deepEqual(story(show(1, 6), SENT, END, show(2, 6)), ["decode 6", "send 6", "decode 6"]);
});

test("what an abandoned step reports is ignored", () => {
  const exact = follow(show(1, 5), SENT, show(1, 6));
  const abandoned = exact.underWay;
  assert.ok(abandoned);
  const moved = act(exact, show(1, 9));
  assert.deepEqual(reduce(table, moved.state, { type: "sent", step: abandoned, data: bytesFor(abandoned) }), {
    state: moved.state,
    effects: [],
  });
});

/** Forty things that happen to a worker, as a seed has them: mostly moves and pictures sent, and now and then the end of a drag. */
function randomActions(next: () => number): { actions: Action[]; dragId: number } {
  return Array.from({ length: 40 }, next).reduce<{ actions: Action[]; dragId: number }>(
    ({ actions, dragId }, roll) => {
      if (roll < 0.55) return { actions: [...actions, show(dragId, Math.floor(next() * FRAMES))], dragId };
      if (roll < 0.95) return { actions: [...actions, SENT], dragId };
      return { actions: [...actions, END], dragId: dragId + 1 };
    },
    { actions: [], dragId: 1 },
  );
}

test("however a drag goes, one step runs at a time and the picture ends on the exact frame", () => {
  for (let seed = 1; seed <= 1500; seed++) {
    const next = random(seed);
    const { actions, dragId } = randomActions(next);
    // The drag comes to rest. At most three steps follow: one under way, a key frame and the exact frame.
    const restFrame = Math.floor(next() * FRAMES);
    const all: Action[] = [...actions, show(dragId, restFrame), SENT, SENT, SENT];
    try {
      // `follow` checks every step on the way, and that only one runs at a time.
      const worker = follow(...all);
      assert.equal(worker.underWay, null, "three steps were not enough to come to rest");
      assert.equal(worker.did.at(-1), `send ${restFrame}`, "the last thing done is not sending the exact frame");
    } catch (cause) {
      // Paste the list into `story` to see it happen.
      throw new Error(`Seed ${seed}: ${all.map(written).join(", ")}`, { cause });
    }
  }
});
