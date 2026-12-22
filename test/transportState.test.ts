// Playback of the picture and the mixer as one transport: docs/editor.md,
// "Video" and "Waiting for audio".
//
// A test says what the transport knows, what happens and what is seen as it
// happens, and looks at what the transport then does. What is seen is written
// out for every step, because the video and the mixer change by themselves.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  IDLE,
  isWaiting,
  reduce,
  steerAfter,
  type Effect,
  type Event,
  type Seen,
  type State,
} from "../src/renderer/src/lib/transportState.ts";

type Video = Seen["video"];
type Audio = NonNullable<Seen["audio"]>;

/** A minute of recording with 10 s to 20 s selected. */
const SELECTION = { start: 10, end: 20, duration: 60 };
const PAUSED: Video = { paused: true, seeking: false, time: 0, rate: 1, readyState: 4 };
const QUIET: Audio = { playing: false, ready: true, heard: 0, latency: 0.02 };

/** What is seen: a paused video that is not seeking, a paused mixer with its audio loaded, and no drag picture. */
const seen = (video: Partial<Video> = {}, audio: Partial<Audio> | null = {}, pictureOn = false): Seen => ({
  video: { ...PAUSED, ...video },
  audio: audio && { ...QUIET, ...audio },
  pictureOn,
  selection: SELECTION,
});

/** The video and the mixer playing together at `time`. */
const playingAt = (time: number, video: Partial<Video> = {}, audio: Partial<Audio> = {}): Seen =>
  seen({ paused: false, time, ...video }, { playing: true, heard: time, ...audio });

const at = (time: number, more: Partial<State> = {}): State => ({ ...IDLE, time, ...more });

/** What the transport does about `event`. */
const does = (state: State, event: Event, now: Seen): Effect[] => reduce(state, event, now).effects;

const kinds = (effects: Effect[]): string[] => effects.map((e) => e.type);

test("a seek moves the playhead, the video and the paused mixer, and ends a drag's picture", () => {
  const { state, effects } = reduce(IDLE, { type: "seek", to: 15 }, seen());
  assert.equal(state.time, 15);
  assert.deepEqual(effects, [
    { type: "endPicture" },
    { type: "seekVideo", time: 15 },
    { type: "cueAudio", time: 15, urgent: false },
    { type: "showTime", time: 15 },
  ]);
});

test("a seek stays inside the recording", () => {
  assert.equal(reduce(IDLE, { type: "seek", to: -3 }, seen()).state.time, 0);
  assert.equal(reduce(IDLE, { type: "seek", to: 99 }, seen()).state.time, 60);
});

test("until the recording's length is known, nothing moves", () => {
  const unknown: Seen = { ...seen(), selection: { start: 0, end: 0, duration: 0 } };
  for (const event of [{ type: "seek", to: 5 }, { type: "play" }, { type: "playFromStart" }] as Event[]) {
    assert.deepEqual(reduce(IDLE, event, unknown), { state: IDLE, effects: [] });
  }
});

test("a playing mixer is sought, and one that playback waits on is cued at once", () => {
  assert.deepEqual(
    does(IDLE, { type: "seek", to: 15 }, playingAt(12)).find((e) => e.type === "seekAudio"),
    { type: "seekAudio", time: 15 },
  );
  // The video plays, and the mixer does not: it was paused for audio that had not loaded.
  const held = seen({ paused: false }, { playing: false });
  assert.deepEqual(
    does(IDLE, { type: "seek", to: 15 }, held).find((e) => e.type === "cueAudio"),
    { type: "cueAudio", time: 15, urgent: true },
  );
});

test("without a mixer, nothing is asked of one", () => {
  const events: Event[] = [
    { type: "seek", to: 15 },
    { type: "pause" },
    { type: "videoStopped" },
    { type: "videoWaiting" },
    { type: "videoPlaying" },
    { type: "frame" },
  ];
  for (const event of events) {
    const effects = does(at(12), event, seen({ paused: false, time: 12.1 }, null));
    assert.deepEqual(
      effects.filter((e) => e.type.endsWith("Audio")),
      [],
    );
  }
});

test("while the video is seeking, only the newest place to seek next is kept", () => {
  const seeking = seen({ seeking: true });
  const first = reduce(IDLE, { type: "seek", to: 15 }, seeking);
  assert.ok(!kinds(first.effects).includes("seekVideo"));
  const second = reduce(first.state, { type: "seek", to: 30 }, seeking);
  assert.ok(!kinds(second.effects).includes("seekVideo"));
  assert.equal(second.state.time, 30);

  // The seek it was making is over. It goes to the newest place, and to no other.
  const next = reduce(second.state, { type: "videoSeeked" }, seen());
  assert.deepEqual(next.effects, [{ type: "seekVideo", time: 30 }]);
  assert.deepEqual(does(next.state, { type: "videoSeeked" }, seen()), [{ type: "pictureSeeked" }]);
});

test("a seek made once the video has stopped seeking leaves nothing waiting from before", () => {
  // The video has finished a seek, and has not said so yet.
  const waiting = reduce(IDLE, { type: "seek", to: 15 }, seen({ seeking: true })).state;
  const moved = reduce(waiting, { type: "seek", to: 30 }, seen({ seeking: false }));
  assert.deepEqual(
    moved.effects.find((e) => e.type === "seekVideo"),
    { type: "seekVideo", time: 30 },
  );
  // When it does say so, it is not sent back to 15.
  assert.deepEqual(does(moved.state, { type: "videoSeeked" }, seen({ seeking: true })), [{ type: "pictureSeeked" }]);
});

test("a drag is shown by the drag picture, and the video seeks once, when the drag ends", () => {
  const dragging = seen({}, {}, true);
  const first = reduce(IDLE, { type: "drag", to: 15 }, dragging);
  const second = reduce(first.state, { type: "drag", to: 16 }, dragging);
  assert.deepEqual(kinds(first.effects), ["showPicture", "cueAudio", "showTime"]);
  assert.deepEqual(kinds(second.effects), ["showPicture", "cueAudio", "showTime"]);
  assert.equal(second.state.time, 16);

  const ended = reduce(second.state, { type: "dragEnd" }, dragging);
  assert.deepEqual(kinds(ended.effects), ["endPicture", "seekVideo", "cueAudio", "showTime"]);
  assert.deepEqual(
    ended.effects.find((e) => e.type === "seekVideo"),
    { type: "seekVideo", time: 16 },
  );
  // A second end has nothing left to bring the video to.
  assert.deepEqual(does(ended.state, { type: "dragEnd" }, dragging), []);
});

test("a drag drops the place the video was to seek next", () => {
  const waiting = reduce(IDLE, { type: "seek", to: 15 }, seen({ seeking: true })).state;
  const dragged = reduce(waiting, { type: "drag", to: 30 }, seen({ seeking: true }, {}, true));
  assert.deepEqual(does(dragged.state, { type: "videoSeeked" }, seen()), [{ type: "pictureSeeked" }]);
});

test("a drag the drag picture cannot show seeks the video, and leaves nothing to do when it ends", () => {
  const dragged = reduce(IDLE, { type: "drag", to: 15 }, seen());
  assert.deepEqual(kinds(dragged.effects), ["seekVideo", "cueAudio", "showTime"]);
  assert.deepEqual(does(dragged.state, { type: "dragEnd" }, seen()), []);
});

test("Play plays from the playhead", () => {
  assert.deepEqual(does(at(15), { type: "play" }, seen({ time: 15 })), [{ type: "playVideo" }]);
});

test("Play on the out point, or at the very end, plays the selection again", () => {
  for (const time of [20, 19.97, 60, 59.96]) {
    const effects = does(at(time), { type: "play" }, seen({ time }));
    assert.deepEqual(
      effects.filter((e) => e.type === "seekVideo" || e.type === "playVideo"),
      [{ type: "seekVideo", time: 10 }, { type: "playVideo" }],
    );
  }
});

test("Play after a drag brings the video to the playhead first", () => {
  const dragged = reduce(IDLE, { type: "drag", to: 15 }, seen({}, {}, true)).state;
  assert.deepEqual(kinds(does(dragged, { type: "play" }, seen({}, {}, true))), [
    "endPicture",
    "seekVideo",
    "cueAudio",
    "showTime",
    "playVideo",
  ]);
});

test("Play from start goes to the start of the selection and plays, playing or not", () => {
  const paused = does(at(15), { type: "playFromStart" }, seen({ time: 15 }));
  assert.deepEqual(
    paused.filter((e) => e.type === "seekVideo" || e.type === "playVideo"),
    [{ type: "seekVideo", time: 10 }, { type: "playVideo" }],
  );
  const playing = does(at(15), { type: "playFromStart" }, playingAt(15));
  assert.deepEqual(
    playing.find((e) => e.type === "seekAudio"),
    { type: "seekAudio", time: 10 },
  );
  assert.equal(kinds(playing).at(-1), "playVideo");
});

test("the toggle pauses a video that plays, and plays one that does not", () => {
  assert.deepEqual(kinds(does(at(15), { type: "toggle" }, playingAt(15))), ["pauseVideo", "pauseAudio"]);
  assert.deepEqual(kinds(does(at(15), { type: "toggle" }, seen({ time: 15 }))), ["playVideo"]);
});

test("a drag of the playhead holds playback, and its end picks it up again", () => {
  const held = reduce(at(15), { type: "scrubStart" }, playingAt(15));
  assert.deepEqual(kinds(held.effects), ["pauseVideo", "pauseAudio"]);
  const ended = reduce(held.state, { type: "dragEnd" }, seen({ time: 15 }));
  assert.deepEqual(kinds(ended.effects), ["playVideo"]);
  // Only the once.
  assert.deepEqual(does(ended.state, { type: "dragEnd" }, seen({ time: 15 })), []);
});

test("a drag of the playhead while paused leaves it paused", () => {
  const held = reduce(at(15), { type: "scrubStart" }, seen({ time: 15 }));
  assert.deepEqual(does(held.state, { type: "dragEnd" }, seen({ time: 15 })), []);
});

test("a held drag that ends on the out point plays the selection again, after the video has caught up", () => {
  const dragging = seen({}, {}, true);
  const held = reduce(at(15), { type: "scrubStart" }, playingAt(15)).state;
  const dragged = reduce(held, { type: "drag", to: 20 }, dragging).state;
  const ended = reduce(dragged, { type: "dragEnd" }, dragging);
  // The video is sent to the playhead. The start has to wait for that seek to be over.
  assert.deepEqual(
    ended.effects.filter((e) => e.type === "seekVideo" || e.type === "playVideo"),
    [{ type: "seekVideo", time: 20 }, { type: "playVideo" }],
  );
  assert.equal(ended.state.time, 10);
  assert.deepEqual(does(ended.state, { type: "videoSeeked" }, seen({ paused: false })), [
    { type: "seekVideo", time: 10 },
  ]);
});

test("a frame follows the video while it plays", () => {
  const { state, effects } = reduce(at(15), { type: "frame" }, playingAt(15.016));
  assert.equal(state.time, 15.016);
  assert.deepEqual(effects, [{ type: "showTime", time: 15.016 }]);
});

test("a frame changes nothing while the video is paused, is seeking, or has somewhere to seek next", () => {
  const state = at(15);
  assert.equal(reduce(state, { type: "frame" }, seen({ time: 16 })).state, state);
  assert.equal(reduce(state, { type: "frame" }, playingAt(16, { seeking: true })).state, state);
  const waiting = at(15, { pendingSeek: 30 });
  assert.equal(reduce(waiting, { type: "frame" }, playingAt(16)).state, waiting);
});

test("playback that reaches the out point stops on it", () => {
  const { state, effects } = reduce(at(19.99), { type: "frame" }, playingAt(20.004));
  assert.equal(state.time, 20);
  assert.deepEqual(effects, [
    { type: "pauseVideo" },
    { type: "pauseAudio" },
    { type: "endPicture" },
    { type: "seekVideo", time: 20 },
    { type: "cueAudio", time: 20, urgent: false },
    { type: "showTime", time: 20 },
  ]);
});

test("playback that began past the out point carries on to the end", () => {
  const { state, effects } = reduce(at(25), { type: "frame" }, playingAt(25.016));
  assert.equal(state.time, 25.016);
  assert.deepEqual(kinds(effects), ["showTime"]);
});

test("the picture is held while the audio there is not loaded, and the audio is asked for once", () => {
  const notReady = playingAt(40, {}, { ready: false });
  const held = reduce(at(40), { type: "frame" }, notReady);
  assert.equal(isWaiting(held.state), true);
  assert.deepEqual(held.effects, [
    { type: "showTime", time: 40 },
    { type: "setRate", rate: 0 },
    { type: "pauseAudio" },
    { type: "cueAudio", time: 40, urgent: true },
  ]);

  // The next frames see the picture stopped and the mixer paused, and ask for nothing more.
  const still = seen({ paused: false, time: 40, rate: 0 }, { ready: false });
  const next = reduce(held.state, { type: "frame" }, still);
  assert.deepEqual(next.effects, [{ type: "showTime", time: 40 }]);
  assert.equal(isWaiting(next.state), true);
});

test("when the audio has loaded, the picture and the sound start together", () => {
  const held = reduce(at(40), { type: "frame" }, playingAt(40, {}, { ready: false })).state;
  const loaded = reduce(held, { type: "frame" }, seen({ paused: false, time: 40, rate: 0 }, { ready: true }));
  assert.equal(isWaiting(loaded.state), false);
  assert.deepEqual(loaded.effects, [
    { type: "showTime", time: 40 },
    { type: "setRate", rate: 1 },
    { type: "playAudio", time: 40 },
  ]);
});

test("a video that is itself stalled when the audio loads starts the sound from its own event", () => {
  const held = reduce(at(40), { type: "frame" }, playingAt(40, {}, { ready: false })).state;
  const stalled = seen({ paused: false, time: 40, rate: 0, readyState: 2 }, { ready: true });
  assert.deepEqual(kinds(does(held, { type: "frame" }, stalled)), ["showTime", "setRate"]);
  assert.deepEqual(does(held, { type: "videoPlaying" }, seen({ paused: false, time: 40 })), [
    { type: "playAudio", time: 40 },
  ]);
});

test("a pause lets go of a picture held for audio, however the pause came", () => {
  const held = reduce(at(40), { type: "frame" }, playingAt(40, {}, { ready: false })).state;
  const stopped = seen({ paused: false, time: 40, rate: 0 }, { ready: false });

  const paused = reduce(held, { type: "pause" }, stopped);
  assert.equal(isWaiting(paused.state), false);
  assert.deepEqual(paused.effects, [{ type: "pauseVideo" }, { type: "setRate", rate: 1 }, { type: "pauseAudio" }]);

  // The video paused by itself, as a media key makes it.
  const byItself = reduce(held, { type: "videoStopped" }, { ...stopped, video: { ...stopped.video, paused: true } });
  assert.equal(isWaiting(byItself.state), false);
  assert.deepEqual(byItself.effects, [{ type: "setRate", rate: 1 }, { type: "pauseAudio" }]);
});

test("the video's own events keep the mixer in step with it", () => {
  assert.equal(reduce(IDLE, { type: "videoPlay" }, seen()).state.playing, true);
  const stopped = reduce(at(15, { playing: true }), { type: "videoStopped" }, seen());
  assert.equal(stopped.state.playing, false);
  assert.deepEqual(stopped.effects, [{ type: "pauseAudio" }]);
  assert.deepEqual(does(at(15), { type: "videoWaiting" }, playingAt(15)), [{ type: "pauseAudio" }]);
  assert.deepEqual(does(at(15), { type: "videoPlaying" }, seen({ paused: false, time: 15.2 })), [
    { type: "playAudio", time: 15.2 },
  ]);
});

test("a picture that has wandered from the sound is steered back, and let go once it is back", () => {
  // The picture is 40 ms ahead, so it plays a little slower.
  const ahead = reduce(at(15), { type: "frame" }, playingAt(15.016, {}, { heard: 14.976 }));
  assert.equal(ahead.state.steer, -1);
  assert.deepEqual(ahead.effects.at(-1), { type: "setRate", rate: 0.97 });

  // Still 20 ms ahead: it keeps the rate it has, and is not told again.
  const closing = reduce(ahead.state, { type: "frame" }, playingAt(15.5, { rate: 0.97 }, { heard: 15.48 }));
  assert.equal(closing.state.steer, -1);
  assert.deepEqual(kinds(closing.effects), ["showTime"]);

  // Within 6 ms: back to its own rate.
  const back = reduce(closing.state, { type: "frame" }, playingAt(16, { rate: 0.97 }, { heard: 15.996 }));
  assert.equal(back.state.steer, 0);
  assert.deepEqual(back.effects.at(-1), { type: "setRate", rate: 1 });
});

test("a picture within 30 ms of the sound is left alone", () => {
  const { state, effects } = reduce(at(15), { type: "frame" }, playingAt(15.016, {}, { heard: 15.04 }));
  assert.equal(state.steer, 0);
  assert.deepEqual(kinds(effects), ["showTime"]);
});

test("which way the picture is steered", () => {
  assert.deepEqual(steerAfter(0, 0.04), { steer: -1, resync: false });
  assert.deepEqual(steerAfter(0, -0.04), { steer: 1, resync: false });
  assert.deepEqual(steerAfter(0, 0.02), { steer: 0, resync: false });
  assert.deepEqual(steerAfter(1, -0.02), { steer: 1, resync: false });
  assert.deepEqual(steerAfter(1, -0.005), { steer: 0, resync: false });
  // Steered too far, to the other side of the sound.
  assert.deepEqual(steerAfter(1, 0.01), { steer: 0, resync: false });
  assert.deepEqual(steerAfter(-1, 0.3), { steer: 0, resync: true });
});

test("a picture more than 200 ms from the sound is not steered: the sound jumps to it", () => {
  const { state, effects } = reduce(
    at(15, { steer: 1 }),
    { type: "frame" },
    playingAt(15.016, { rate: 1.03 }, { heard: 15.4, latency: 0.02 }),
  );
  assert.equal(state.steer, 0);
  assert.deepEqual(effects, [
    { type: "showTime", time: 15.016 },
    { type: "seekAudio", time: 15.036 },
    { type: "setRate", rate: 1 },
  ]);
});

test("the picture is not steered while the mixer is paused or the video cannot play on", () => {
  const far = { heard: 14 };
  assert.deepEqual(kinds(does(at(15), { type: "frame" }, playingAt(15.016, {}, { ...far, playing: false }))), [
    "showTime",
  ]);
  assert.deepEqual(kinds(does(at(15), { type: "frame" }, playingAt(15.016, { readyState: 2 }, far))), ["showTime"]);
});
