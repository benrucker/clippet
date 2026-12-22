// Which page the app is on, and the pages visited: docs/library.md, "Back and forward" and "Persistence".
//
// Most tests here tell a story: what the user does, in order. `story` gives back
// what the app knew after each step and what it did about it.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fallbackFor,
  initial,
  reduce,
  type Effect,
  type Event,
  type State,
} from "../src/renderer/src/lib/routeState.ts";
import type { Library, ProbeResult, Route } from "../src/shared/types.ts";

const GAMES: Route = { name: "games" };
const game = (name: string): Route => ({ name: "game", game: name });
const editor = (name: string, recording: string): Route => ({ name: "editor", game: name, recording });
const clip = (name: string, path: string): Route => ({ name: "clip", game: name, clip: path });

/** What reading a recording gives. */
const readOf = (recording: string): ProbeResult => ({
  ok: true,
  info: { path: recording, duration: 60, pixFmt: "yuv420p", audio: [] },
});

const go = (route: Route, kind?: "fade"): Event => ({ type: "go", route, kind });
/** The recording has been read. */
const read = (recording: string): Event => ({ type: "read", recording, read: readOf(recording) });
/** A thumb button of the mouse, before the library has been scanned. */
const back: Event = { type: "step", by: -1, lib: null, scanned: false };
const forward: Event = { type: "step", by: 1, lib: null, scanned: false };

/** A file of the library, of which a route only looks at the path. */
const file = (path: string): { path: string; name: string; mtimeMs: number; size: number } => ({
  path,
  name: path,
  mtimeMs: 0,
  size: 0,
});

/** A library with one game, which has the recordings and the clips at these paths. */
const libraryOf = (name: string, recordings: string[], clips: string[] = []): Library => ({
  root: "root",
  games: [
    {
      name,
      recordings: recordings.map(file),
      clips: clips.map((path) => ({ ...file(path), source: null, range: null, recording: null })),
      latestMs: 0,
    },
  ],
});

interface Step {
  state: State;
  effects: Effect[];
}

/** The app opens on `start`, and then `events` happen. What it knew and did, first as it opened and then after each. */
function story(start: Route, events: Event[]): Step[] {
  const steps: Step[] = [initial(start)];
  for (const event of events) steps.push(reduce(steps.at(-1)!.state, event));
  return steps;
}

/** Where the story ends. */
const ending = (start: Route, events: Event[]): State => story(start, events).at(-1)!.state;

/** The page turns that the steps made, by their kind. */
const turns = (steps: Step[]): string[] =>
  steps.flatMap((s) => s.effects.flatMap((e) => (e.type === "turn" ? [e.kind] : [])));

test("a page that is not the editor is turned to at once, and remembered", () => {
  const [, opened] = story(GAMES, [go(game("Rocket League"))]);
  assert.deepEqual(opened!.state.route, game("Rocket League"));
  assert.deepEqual(opened!.effects, [
    { type: "save", route: game("Rocket League") },
    { type: "turn", kind: "forward" },
  ]);
});

test("the editor is turned to once its recording has been read, and opens with what the read gave", () => {
  const [, asked, arrived] = story(game("Rocket League"), [go(editor("Rocket League", "a.mp4")), read("a.mp4")]);
  assert.deepEqual(asked!.state.route, game("Rocket League"));
  assert.deepEqual(asked!.effects, [{ type: "read", recording: "a.mp4" }]);
  assert.deepEqual(arrived!.state.route, editor("Rocket League", "a.mp4"));
  assert.deepEqual(arrived!.state.opened, readOf("a.mp4"));
  assert.deepEqual(turns([arrived!]), ["forward"]);
});

test("only the last page asked for is turned to", () => {
  const another = story(game("Rocket League"), [
    go(editor("Rocket League", "a.mp4")),
    go(editor("Rocket League", "b.mp4")),
    read("a.mp4"),
    read("b.mp4"),
  ]);
  assert.deepEqual(turns(another), ["forward"]);
  assert.deepEqual(another.at(-1)!.state.route, editor("Rocket League", "b.mp4"));

  const away = story(game("Rocket League"), [go(editor("Rocket League", "a.mp4")), go(GAMES), read("a.mp4")]);
  assert.deepEqual(turns(away), ["back"]);
  assert.deepEqual(away.at(-1)!.state.route, GAMES);
});

test("a page turns forward when it is as deep or deeper, back when it is shallower, and as it is told to", () => {
  const steps = story(GAMES, [
    go(game("Rocket League")),
    go(clip("Rocket League", "c.mp4")),
    go(editor("Rocket League", "a.mp4")),
    read("a.mp4"),
    go(game("Rocket League")),
    go(GAMES, "fade"),
  ]);
  assert.deepEqual(turns(steps), ["forward", "forward", "forward", "back", "fade"]);
});

test("Back and Forward step through the pages visited", () => {
  const visited = [go(game("Rocket League")), go(clip("Rocket League", "c.mp4"))];
  assert.deepEqual(ending(GAMES, [...visited, back]).route, game("Rocket League"));
  assert.deepEqual(ending(GAMES, [...visited, back, back]).route, GAMES);
  assert.deepEqual(ending(GAMES, [...visited, back, back, back]).route, GAMES);
  assert.deepEqual(ending(GAMES, [...visited, back, back, forward]).route, game("Rocket League"));
  assert.deepEqual(ending(GAMES, [...visited, forward]).route, clip("Rocket League", "c.mp4"));
});

test("stepping to the editor reads its recording first", () => {
  const steps = story(game("Rocket League"), [go(editor("Rocket League", "a.mp4")), read("a.mp4"), back, forward]);
  assert.deepEqual(steps.at(-1)!.state.route, game("Rocket League"));
  assert.deepEqual(steps.at(-1)!.effects, [{ type: "read", recording: "a.mp4" }]);
  assert.deepEqual(reduce(steps.at(-1)!.state, read("a.mp4")).state.route, editor("Rocket League", "a.mp4"));
});

test("a page opened after going back takes the place of the pages that were ahead", () => {
  const state = ending(GAMES, [
    go(game("Rocket League")),
    go(clip("Rocket League", "c.mp4")),
    back,
    back,
    go(game("Valorant")),
  ]);
  assert.deepEqual(state.history.entries, [GAMES, game("Valorant")]);
  assert.deepEqual(reduce(state, forward).state.route, game("Valorant"));
});

test("a step passes over a page that is gone, once the library has been scanned", () => {
  const visited = [go(game("Rocket League")), go(clip("Rocket League", "c.mp4")), go(game("Rocket League"))];
  // The clip has been deleted since.
  const lib = libraryOf("Rocket League", ["a.mp4"]);
  assert.deepEqual(ending(GAMES, [...visited, { type: "step", by: -1, lib, scanned: true }]).route, GAMES);
  // Before the scan, nothing counts as gone.
  assert.deepEqual(
    ending(GAMES, [...visited, { type: "step", by: -1, lib: null, scanned: false }]).route,
    clip("Rocket League", "c.mp4"),
  );
});

test("a step passes over a page that is the one shown", () => {
  const state = ending(GAMES, [go(game("Rocket League")), go(game("Rocket League")), go(game("Rocket League"))]);
  assert.deepEqual(reduce(state, back).state.route, GAMES);
});

test("after a relaunch, Back walks up the pages above the one the app reopened on", () => {
  const reopened = clip("Rocket League", "c.mp4");
  assert.equal(initial(reopened).state.restored, true);
  assert.deepEqual(ending(reopened, [back]).route, game("Rocket League"));
  assert.deepEqual(ending(reopened, [back, back]).route, GAMES);
  assert.equal(ending(reopened, [back]).restored, false);
});

test("an editor the app reopens on reads its recording, and gets it without a page turn", () => {
  const [opening, known] = story(editor("Rocket League", "a.mp4"), [read("a.mp4")]);
  assert.deepEqual(opening!.effects, [{ type: "read", recording: "a.mp4" }]);
  assert.equal(opening!.state.opened, null);
  assert.deepEqual(known!.state.opened, readOf("a.mp4"));
  assert.deepEqual(known!.effects, []);
  assert.equal(known!.state.restored, true);
});

test("a read that nothing waits for changes nothing", () => {
  const state = ending(GAMES, [go(game("Rocket League"))]);
  assert.equal(reduce(state, read("a.mp4")).state, state);
});

test("the last game and the last file opened are kept on the pages that are not theirs", () => {
  const state = ending(GAMES, [go(game("Rocket League")), go(clip("Rocket League", "c.mp4")), go(GAMES)]);
  assert.equal(state.lastGame, "Rocket League");
  assert.equal(state.lastOpened, "c.mp4");
});

test("starting again leaves the games page, nothing to go back to, and no page turn", () => {
  const steps = story(GAMES, [go(game("Rocket League")), go(editor("Rocket League", "a.mp4")), { type: "reset" }]);
  const { state, effects } = steps.at(-1)!;
  assert.deepEqual(state.route, GAMES);
  assert.deepEqual(effects, []);
  assert.equal(reduce(state, back).state, state);
  // The recording that was being read is not turned to after this.
  assert.equal(reduce(state, read("a.mp4")).state, state);
});

test("a page whose file or game is gone falls back to the page above the first that is gone", () => {
  const lib = libraryOf("Rocket League", ["a.mp4"], ["c.mp4"]);
  assert.equal(fallbackFor(editor("Rocket League", "a.mp4"), lib), undefined);
  assert.equal(fallbackFor(clip("Rocket League", "c.mp4"), lib), undefined);
  assert.deepEqual(fallbackFor(editor("Rocket League", "gone.mp4"), lib), game("Rocket League"));
  assert.deepEqual(fallbackFor(clip("Rocket League", "gone.mp4"), lib), game("Rocket League"));
  assert.deepEqual(fallbackFor(editor("Valorant", "a.mp4"), lib), GAMES);
  assert.deepEqual(fallbackFor(game("Valorant"), lib), GAMES);
  assert.equal(fallbackFor(GAMES, null), undefined);
});
