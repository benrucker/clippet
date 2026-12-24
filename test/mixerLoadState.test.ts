// How a recording's audio is brought in for the preview: docs/editor.md,
// "Loading the audio", "Streamed recordings" and "Waiting for audio".
//
// Most tests here tell a story: what happens to a recording's audio, in order.
// `story` gives back what was known after each step and what was done about it.
// Every state is frozen on the way, so a step that changed one in place would throw.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fitsInMemory,
  isReady,
  isStreamed,
  opening,
  reduce,
  type Effect,
  type Event,
  type State,
} from "../src/renderer/src/lib/mixerLoadState.ts";

const RATE = 48000;
/** Seconds as frames. */
const s = (seconds: number): number => seconds * RATE;
const GB = 2 ** 30;

function frozen<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(frozen);
  }
  return value;
}

interface Step {
  state: State;
  effects: Effect[];
}

/** A recording of two tracks opens, and then `events` happen. What was known and done after each. */
function story(whole: boolean, events: Event[]): Step[] {
  const steps: Step[] = [{ state: frozen(opening(2, whole)), effects: [] }];
  for (const event of events) steps.push(frozen(reduce(steps.at(-1)!.state, event)));
  return steps;
}

const ending = (whole: boolean, events: Event[]): Step => story(whole, events).at(-1)!;
/** Everything that was done, in order. */
const done = (steps: Step[]): Effect[] => steps.flatMap((step) => step.effects);

const kinds = (effects: Effect[]): string[] => effects.map((e) => e.type);

/** The playhead jumps to `seconds` while playback waits on it, at `now` ms. */
const jump = (seconds: number, now = 10_000): Event => ({ type: "moved", playhead: s(seconds), urgent: true, now });
/** The playhead is put at `seconds` while paused. */
const rest = (seconds: number, now = 10_000): Event => ({ type: "moved", playhead: s(seconds), urgent: false, now });
const waited = (wait: number, seconds: number, now = 10_000): Event => ({
  type: "waited",
  wait,
  playhead: s(seconds),
  now,
});
/** A streaming decoder of `run` has `seconds` of audio ready for `track`, with the playhead at `playhead` seconds. */
const block = (run: number, track: number, seconds: number, playhead: number): Event => ({
  type: "block",
  run,
  track,
  frames: s(seconds),
  playhead: s(playhead),
});
const wholeRead = (track: number, seconds: number): Event => ({ type: "wholeRead", track, frames: s(seconds) });
const wholeOver = (track: number): Event => ({ type: "wholeOver", track });

/** A stream is started for a recording opened at five minutes, and both tracks get their first `seconds`. */
const streamingFrom5Min = (seconds: number): Event[] => [
  jump(300),
  waited(1, 300),
  block(1, 0, seconds, 300),
  block(1, 1, seconds, 300),
];

test("a recording is held in memory when no track is too long and the machine has the room", () => {
  const hour = s(3600);
  assert.equal(fitsInMemory(hour, 2, 32 * GB, 16 * GB), true);
  // Chromium refuses a buffer of 2 GB, which is about 86 minutes of one track.
  assert.equal(fitsInMemory(s(86 * 60), 1, 64 * GB, 48 * GB), true);
  assert.equal(fitsInMemory(s(88 * 60), 1, 64 * GB, 48 * GB), false);
  // Two tracks of an hour take 2.8 GB: more than half of 4 GB.
  assert.equal(fitsInMemory(hour, 2, 4 * GB, 16 * GB), false);
  // And they would leave less than 2 GB of the 4 GB that are free.
  assert.equal(fitsInMemory(hour, 2, 32 * GB, 4 * GB), false);
  assert.equal(fitsInMemory(hour, 2, 32 * GB, 5 * GB), true);
});

test("a recording opened at its start waits for the whole decode, and streams nothing", () => {
  const steps = story(true, [jump(0), wholeRead(0, 1.4), wholeRead(1, 0.2)]);
  assert.deepEqual(done(steps), []);
  // Ready once every track has half a second from the playhead on.
  assert.equal(isReady(steps.at(-1)!.state, 0), false);
  const both = reduce(steps.at(-1)!.state, wholeRead(1, 1.4)).state;
  assert.equal(isReady(both, 0), true);
  assert.equal(isReady(both, s(0.9)), true);
  assert.equal(isReady(both, s(1)), false);
});

test("a jump within a minute of the whole decode is left to it", () => {
  const steps = story(true, [jump(0), wholeRead(0, 30), wholeRead(1, 30), jump(89)]);
  assert.deepEqual(done(steps), []);
  assert.deepEqual(kinds(ending(true, [jump(0), wholeRead(0, 30), wholeRead(1, 30), jump(91)]).effects), ["wait"]);
  // It is as far along as its slowest track.
  assert.deepEqual(kinds(ending(true, [jump(0), wholeRead(0, 30), wholeRead(1, 5), jump(70)]).effects), ["wait"]);
});

test("a recording opened far in starts a stream at once, from 5 seconds before the playhead", () => {
  const [, asked, started] = story(true, [jump(300), waited(1, 300)]);
  assert.deepEqual(asked!.effects, [{ type: "wait", wait: 1, ms: 0 }]);
  assert.deepEqual(started!.effects, [{ type: "restream", run: 1, seconds: 295 }]);
});

test("a stream never starts before the start of the recording", () => {
  const started = ending(false, [jump(2), waited(1, 2)]);
  assert.deepEqual(started.effects, [{ type: "restream", run: 1, seconds: 0 }]);
});

test("a streamed block is handed over as the audio that follows the last, and what is a minute behind is let go", () => {
  const steps = story(false, [jump(300), waited(1, 300), block(1, 0, 1.5, 300), block(1, 0, 1.5, 301)]);
  assert.deepEqual(done(steps.slice(3)), [
    { type: "feed", track: 0, frame: s(295), drop: s(240) },
    { type: "feed", track: 0, frame: s(296.5), drop: s(241) },
  ]);
});

test("the picture waits until every track has the audio at the playhead", () => {
  const one = ending(false, [jump(300), waited(1, 300), block(1, 0, 6, 300)]).state;
  assert.equal(isReady(one, s(300)), false);
  const both = reduce(one, block(1, 1, 6, 300)).state;
  assert.equal(isReady(both, s(300)), true);
  // It has 295 s to 301 s, and half a second is wanted from the playhead on.
  assert.equal(isReady(both, s(300.5)), true);
  assert.equal(isReady(both, s(300.6)), false);
  assert.equal(isReady(both, s(294)), false);
  // A quarter of a second is wanted before the playhead too, for a track's filter to run over first.
  assert.equal(isReady(both, s(295.25)), true);
  assert.equal(isReady(both, s(295.2)), false);
});

test("a decoder that is a minute ahead of the playhead is held back until the playhead moves on", () => {
  // The stream began at 295 s and has handed over 65 s, so it is at 360 s with the playhead at 300 s.
  const steps = story(false, [
    ...streamingFrom5Min(65),
    // A minute ahead, and no more: these are taken.
    block(1, 0, 1.5, 300),
    block(1, 1, 1.5, 300),
    // These would begin at 361.5 s. They wait.
    block(1, 0, 1.5, 300),
    block(1, 1, 1.5, 300),
    { type: "playedTo", playhead: s(301) },
    { type: "playedTo", playhead: s(301.5) },
  ]);
  assert.deepEqual(done(steps.slice(5, 7)), [
    { type: "feed", track: 0, frame: s(360), drop: s(240) },
    { type: "feed", track: 1, frame: s(360), drop: s(240) },
  ]);
  assert.deepEqual(done(steps.slice(7, 10)), []);
  assert.deepEqual(steps.at(-1)!.effects, [
    { type: "feed", track: 0, frame: s(361.5), drop: s(241.5) },
    { type: "feed", track: 1, frame: s(361.5), drop: s(241.5) },
  ]);
  // Each is handed over the once.
  assert.deepEqual(reduce(steps.at(-1)!.state, { type: "playedTo", playhead: s(302) }).effects, []);
});

test("a jump to where the stream is, or will be within 10 seconds, starts no other", () => {
  const streaming = streamingFrom5Min(20);
  // It holds 295 s to 315 s.
  for (const to of [295.25, 300, 315, 325]) assert.deepEqual(ending(false, [...streaming, jump(to)]).effects, []);
  for (const to of [294, 326, 100]) assert.deepEqual(kinds(ending(false, [...streaming, jump(to)]).effects), ["wait"]);
});

test("a jump to where the stream has less than a filter's run-up before it starts another", () => {
  // It holds 295 s on, which leaves a filter nothing to run over before 295 s and too little before 295.2 s.
  const streaming = streamingFrom5Min(20);
  for (const to of [295, 295.2]) assert.deepEqual(kinds(ending(false, [...streaming, jump(to)]).effects), ["wait"]);
  // The new one starts 5 seconds before the playhead, as every stream does, which is run-up enough.
  const again = ending(false, [...streaming, jump(295), waited(2, 295)]);
  assert.deepEqual(again.effects, [{ type: "restream", run: 2, seconds: 290 }]);
  // At the start of the recording there is nothing before the playhead to want.
  const fromStart = [jump(2), waited(1, 2), block(1, 0, 6, 2), block(1, 1, 6, 2)];
  assert.equal(isReady(ending(false, fromStart).state, 0), true);
  assert.deepEqual(ending(false, [...fromStart, jump(0)]).effects, []);
});

test("a jump forward frees a decoder that was held back", () => {
  const held = [...streamingFrom5Min(65), block(1, 0, 1.5, 300), block(1, 0, 1.5, 300)];
  assert.deepEqual(ending(false, held).effects, []);
  assert.deepEqual(ending(false, [...held, jump(310)]).effects, [
    { type: "feed", track: 0, frame: s(361.5), drop: s(250) },
  ]);
});

test("a jump back past what is still kept starts a new stream", () => {
  // The playhead has gone on to 400 s, and everything before 340 s has been let go.
  const streaming = [...streamingFrom5Min(65), { type: "playedTo", playhead: s(400) } as Event, block(1, 0, 1.5, 400)];
  assert.deepEqual(ending(false, [...streaming, jump(345)]).effects, []);
  assert.deepEqual(kinds(ending(false, [...streaming, jump(330)]).effects), ["wait"]);
});

test("streams start at least a quarter of a second apart, and a paused playhead has to rest that long", () => {
  const started = [jump(300, 1000), waited(1, 300, 1000)];
  // Playback waits on it: as soon as the quarter second since the last start is up.
  assert.deepEqual(ending(false, [...started, jump(900, 1100)]).effects, [{ type: "wait", wait: 2, ms: 150 }]);
  assert.deepEqual(ending(false, [...started, jump(900, 5000)]).effects, [{ type: "wait", wait: 2, ms: 0 }]);
  // Paused, the playhead may be on its way somewhere else.
  assert.deepEqual(ending(false, [...started, rest(900, 5000)]).effects, [{ type: "wait", wait: 2, ms: 250 }]);
});

test("only the last place the playhead jumped to gets a stream", () => {
  const steps = story(false, [
    jump(300, 1000),
    waited(1, 300, 1000),
    rest(600, 2000),
    rest(900, 2100),
    waited(2, 900, 2250),
    waited(3, 900, 2350),
  ]);
  assert.deepEqual(steps.at(-2)!.effects, []);
  assert.deepEqual(steps.at(-1)!.effects, [{ type: "restream", run: 2, seconds: 895 }]);
});

test("a jump back to where the stream is calls off the stream that was to follow the playhead", () => {
  assert.deepEqual(ending(false, [...streamingFrom5Min(20), rest(900), rest(300), waited(2, 300)]).effects, []);
});

test("a new stream starts from nothing, and a decoder of the one before has nothing to hand over", () => {
  const steps = story(false, [
    ...streamingFrom5Min(20),
    jump(900),
    waited(2, 900),
    block(1, 0, 1.5, 900),
    block(2, 0, 1.5, 900),
  ]);
  assert.equal(isReady(steps.at(-3)!.state, s(300)), false);
  assert.deepEqual(steps.at(-2)!.effects, []);
  assert.deepEqual(steps.at(-1)!.effects, [{ type: "feed", track: 0, frame: s(895), drop: s(840) }]);
});

test("a track whose decoder has no more to give holds nothing back", () => {
  // The first track ends 3 s into the stream. The second has 20 s.
  const { state } = ending(false, [
    jump(300),
    waited(1, 300),
    block(1, 0, 3, 300),
    { type: "streamOver", run: 1, track: 0 },
    block(1, 1, 20, 300),
  ]);
  assert.equal(isReady(state, s(310)), true);
  assert.deepEqual(reduce(state, jump(320)).effects, []);
  // The end of a stream that has been stopped means nothing.
  assert.equal(reduce(state, { type: "streamOver", run: 0, track: 1 }).state, state);
});

test("until the whole decode reaches it, a track plays from the stream", () => {
  const { state } = ending(true, [...streamingFrom5Min(20), wholeRead(0, 400), wholeRead(1, 100)]);
  // At 310 s the first track has both, and the second only the stream.
  assert.equal(isReady(state, s(310)), true);
  // At 50 s, before what the stream keeps, the first track's whole decode has it too, and so has the second's.
  assert.equal(isReady(state, s(50)), true);
  // At 350 s only the first track's whole decode has anything.
  assert.equal(isReady(state, s(350)), false);
});

test("once every whole track is in, the stream is done with and everywhere is ready", () => {
  const steps = story(true, [...streamingFrom5Min(20), wholeOver(0), wholeOver(1)]);
  assert.deepEqual(steps.at(-2)!.effects, []);
  assert.deepEqual(steps.at(-1)!.effects, [{ type: "endStream" }]);
  const { state } = steps.at(-1)!;
  assert.equal(state.stream, null);
  assert.equal(isStreamed(state), false);
  assert.equal(isReady(state, s(3000)), true);
  // Nothing that comes after has anything to do.
  for (const event of [jump(900), waited(2, 900), block(1, 0, 1.5, 900), { type: "playedTo", playhead: s(900) }]) {
    assert.deepEqual(reduce(state, event as Event), { state, effects: [] });
  }
});

test("a wait that ends after the whole tracks are in starts no stream", () => {
  assert.deepEqual(ending(true, [jump(300), wholeOver(0), wholeOver(1), waited(1, 300)]).effects, []);
});

test("a recording that does not fit in memory is streamed for as long as it is open", () => {
  const { state, effects } = ending(false, [...streamingFrom5Min(20), wholeOver(0), wholeOver(1)]);
  assert.deepEqual(effects, []);
  assert.equal(isStreamed(state), true);
  assert.equal(isReady(state, s(310)), true);
  assert.equal(isReady(state, s(3000)), false);
  assert.equal(isStreamed(opening(2, true)), false);
});
