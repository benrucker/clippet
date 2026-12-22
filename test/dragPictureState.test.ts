// What the page does about a drag's picture.
//
// Most tests here tell a story: what happens to the page, in order. `story`
// gives back what the page did about it, which is all a test looks at. What the
// page keeps in its state is its own business.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  OFF,
  reduce,
  type Effect,
  type Event,
  type Size,
  type State,
} from "../src/renderer/src/lib/dragPictureState.ts";
import { random } from "./random.ts";

const ROOM: Size = { maxWidth: 960, maxHeight: 540 };

/** The worker has opened the recording. */
const READY: Event = { type: "ready" };
/** The worker cannot show the recording. */
const FAILED: Event = { type: "failed" };
/** The playhead is let go of. */
const END: Event = { type: "endDrag" };
/** The video has sought to the playhead. */
const SEEKED: Event = { type: "videoSeeked" };
/** The playhead is dragged to `time`. */
const showAt = (time: number, size = ROOM): Event => ({ type: "showAt", time, size });
/** The video has painted the frame it sought after the drag `dragId`. */
const painted = (dragId: number): Event => ({ type: "videoPainted", dragId });
/** A picture comes from the worker, for the drag `dragId`. */
const picture = (dragId: number): Extract<Event, { type: "picture" }> => ({
  type: "picture",
  dragId,
  bitmap: { width: 960, height: 540, close: () => {} },
});

/** An event as a test writes it. */
function written(event: Event): string {
  switch (event.type) {
    case "ready":
      return "READY";
    case "failed":
      return "FAILED";
    case "endDrag":
      return "END";
    case "videoSeeked":
      return "SEEKED";
    case "showAt":
      return `showAt(${event.time})`;
    case "videoPainted":
      return `painted(${event.dragId})`;
    case "picture":
      return `picture(${event.dragId})`;
  }
}

/** What the page does, as a test reads it. */
function described(effect: Effect): string {
  switch (effect.type) {
    case "post":
      return effect.message.type === "show"
        ? `ask for ${effect.message.time}s in drag ${effect.message.dragId}`
        : `tell the worker: ${effect.message.type}`;
    case "draw":
      return "draw";
    case "discard":
      return "discard";
    case "hideCanvas":
      return "hide the canvas";
    case "awaitVideoPaint":
      return `wait for the video to paint after drag ${effect.dragId}`;
    case "warmUp":
      return "warm up";
  }
}

interface Step {
  event: Event;
  effects: Effect[];
}

/** A page as a story follows it. */
interface Followed {
  state: State;
  /** What has happened to it, and what it did about each thing. */
  steps: Step[];
}

function tell({ state, steps }: Followed, event: Event): Followed {
  const outcome = reduce(state, event);
  return { state: outcome.state, steps: [...steps, { event, effects: outcome.effects }] };
}

const follow = (...events: Event[]): Followed => events.reduce(tell, { state: OFF, steps: [] });

/** What a page does when these things happen to it, in order. */
const story = (...events: Event[]): string[] => follow(...events).steps.flatMap((step) => step.effects.map(described));

/** A story that leaves out what the page did about `setup`. */
const after =
  (...setup: Event[]) =>
  (...events: Event[]): string[] =>
    story(...setup, ...events).slice(story(...setup).length);

const whenReady = after(READY);
/** In drag 1. */
const whileDragging = after(READY, showAt(1));
/** With drag 1 let go of, and the video yet to paint. */
const onceLetGo = after(READY, showAt(1), END);

test("until the worker is ready, nothing is shown and the video has to seek", () => {
  assert.deepEqual(story(showAt(1), END, SEEKED), []);
});

test("the GPU is warmed up once the worker is ready", () => {
  assert.deepEqual(story(READY), ["warm up"]);
});

test("the first move begins a drag, and each move asks the worker for a picture", () => {
  assert.deepEqual(whenReady(showAt(1), showAt(2)), ["ask for 1s in drag 1", "ask for 2s in drag 1"]);
});

test("a drag keeps the room it measured when it began", () => {
  const { steps } = follow(READY, showAt(1, ROOM), showAt(2, { maxWidth: 1, maxHeight: 1 }));
  assert.deepEqual(steps.at(-1)?.effects, [{ type: "post", message: { type: "show", dragId: 1, time: 2, ...ROOM } }]);
});

test("a picture for the drag is drawn, and any other is let go of", () => {
  assert.deepEqual(whileDragging(picture(1)), ["draw"]);
  assert.deepEqual(whileDragging(picture(2)), ["discard"]);
  assert.deepEqual(story(picture(1)), ["discard"]);
  assert.deepEqual(whenReady(picture(1)), ["discard"]);
  assert.deepEqual(onceLetGo(picture(1)), ["discard"]);
  // The next drag does not draw the last one's.
  assert.deepEqual(onceLetGo(showAt(3), picture(1)), ["ask for 3s in drag 2", "discard"]);
});

test("letting go stops the worker, and the canvas stays until the video has painted", () => {
  assert.deepEqual(whileDragging(END), ["tell the worker: endDrag"]);
  assert.deepEqual(onceLetGo(SEEKED), ["wait for the video to paint after drag 1"]);
  assert.deepEqual(onceLetGo(SEEKED, painted(1)), ["wait for the video to paint after drag 1", "hide the canvas"]);
  // The video is asked twice over whether it has painted, and the second answer changes nothing.
  assert.deepEqual(onceLetGo(SEEKED, painted(1), painted(1)), onceLetGo(SEEKED, painted(1)));
});

test("a seek that finishes during a drag does not take the canvas away", () => {
  assert.deepEqual(whileDragging(SEEKED), []);
});

test("a seek with no drag before it does nothing", () => {
  assert.deepEqual(whenReady(SEEKED), []);
});

test("a drag begun before the video has painted keeps the canvas, under a new number", () => {
  const again = after(READY, showAt(1), END, SEEKED);
  assert.deepEqual(again(showAt(2), painted(1)), ["ask for 2s in drag 2"]);
  // Nor does the earlier drag's paint end the hand-over of this one. Its own does.
  assert.deepEqual(again(showAt(2), END, painted(1)), ["ask for 2s in drag 2", "tell the worker: endDrag"]);
  assert.deepEqual(again(showAt(2), END, painted(2)), [
    "ask for 2s in drag 2",
    "tell the worker: endDrag",
    "hide the canvas",
  ]);
});

test("each drag has a number of its own", () => {
  assert.deepEqual(after(READY, showAt(1), END, SEEKED, painted(1))(showAt(2)), ["ask for 2s in drag 2"]);
});

test("ending a drag that is not on does nothing", () => {
  assert.deepEqual(story(END), []);
  assert.deepEqual(whenReady(END), []);
  assert.deepEqual(onceLetGo(END), []);
});

test("a failure hides the canvas and leaves everything to the video from then on", () => {
  assert.deepEqual(whileDragging(FAILED), ["hide the canvas"]);
  assert.deepEqual(whileDragging(FAILED, showAt(2), END, SEEKED, painted(1)), ["hide the canvas"]);
  assert.deepEqual(whileDragging(FAILED, picture(1)), ["hide the canvas", "discard"]);
});

/** One thing that can happen to a page that is ready, as a seed has it. `lastDrag` is the number of the last drag it began. */
function randomEvent(next: () => number, lastDrag: number): Event {
  const roll = next();
  // A paint or a picture is for the last drag or the one before, so that both kinds come up often.
  const dragId = lastDrag - Math.floor(next() * 2);
  if (roll < 0.3) return showAt(Math.floor(next() * 10));
  if (roll < 0.45) return END;
  if (roll < 0.6) return SEEKED;
  if (roll < 0.75) return painted(dragId);
  return picture(dragId);
}

/** The number the page gave the drag it asked the worker about, if it asked. */
const dragsAsked = (effects: Effect[]): number[] =>
  effects.flatMap((effect) =>
    effect.type === "post" && effect.message.type === "show" ? [effect.message.dragId] : [],
  );

/** What the events alone say: the drag that is on, by the number the page gave it, and the last number given. */
interface Seen {
  dragOn: number | null;
  lastDrag: number;
}

/** Checks what the page did at one step, and gives what the events say after it. */
function checked(seen: Seen, { event, effects }: Step): Seen {
  if (event.type === "picture") {
    const [effect, ...more] = effects;
    const drawnOrLetGo = effect && more.length === 0 && (effect.type === "draw" || effect.type === "discard");
    assert.ok(drawnOrLetGo, "a picture is drawn or let go of, and nothing else");
    assert.equal(effect.type, event.dragId === seen.dragOn ? "draw" : "discard");
    assert.equal(effect.bitmap, event.bitmap, "it is the picture that came");
  } else {
    assert.ok(!effects.some((effect) => effect.type === "draw"), "only a picture that comes is drawn");
  }
  if (seen.dragOn !== null) {
    assert.ok(!effects.some((effect) => effect.type === "hideCanvas"), "the canvas is not hidden in a drag");
  }
  if (event.type === "endDrag") return { ...seen, dragOn: null };
  if (event.type !== "showAt") return seen;
  const [dragId, ...more] = dragsAsked(effects);
  assert.ok(dragId !== undefined && more.length === 0, "each move asks the worker once");
  if (seen.dragOn === null) assert.ok(dragId > seen.lastDrag, "a new drag has a number no drag had before");
  else assert.equal(dragId, seen.dragOn, "a drag keeps its number");
  return { dragOn: dragId, lastDrag: dragId };
}

test("whatever happens, only the pictures of the drag that is on are drawn, and its canvas is not hidden", () => {
  for (let seed = 1; seed <= 1500; seed++) {
    const next = random(seed);
    const { steps } = Array.from({ length: 40 }).reduce<Followed>(
      (page) => tell(page, randomEvent(next, dragsAsked(page.steps.flatMap((step) => step.effects)).at(-1) ?? 0)),
      follow(READY),
    );
    try {
      steps.reduce(checked, { dragOn: null, lastDrag: 0 });
    } catch (cause) {
      // Paste the list into `story` to see it happen.
      throw new Error(`Seed ${seed}: ${steps.map((step) => written(step.event)).join(", ")}`, { cause });
    }
  }
});
