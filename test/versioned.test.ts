// How config.json and trims.json are read, upgraded and set aside: docs/saved-data.md,
// "Versions" and "Files a build cannot use".

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { z } from "zod";
import { configFormat } from "../src/main/configFormat.ts";
import { trimsFormat } from "../src/main/trimsFormat.ts";
import { loadVersioned, serialize, writeAtomic, type Format } from "../src/main/versioned.ts";

interface Notes {
  title: string;
  pages: number;
}

/** A format in its third version: `name` became `title`, and then `pages` came in. */
const NOTES: Format<Notes> = {
  version: 3,
  steps: {
    1: ({ name, ...rest }) => ({ ...rest, title: name }),
    2: (old) => ({ ...old, pages: 1 }),
  },
  schema: z.object({ title: z.string(), pages: z.number().catch(0) }),
  fallback: () => ({ title: "untitled", pages: 0 }),
};
const FALLBACK = NOTES.fallback();

/** A data folder of its own for the test, which reports nothing it logs. */
function folder(t: TestContext): { file: string; names: () => string[]; read: (name: string) => string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clippet-saved-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  t.mock.method(console, "error", () => {});
  return {
    file: path.join(dir, "notes.json"),
    names: () => fs.readdirSync(dir).sort(),
    read: (name) => fs.readFileSync(path.join(dir, name), "utf-8"),
  };
}

/** Saves `text` as the file, and returns what loading it gives. */
function load<T extends object>(file: string, text: string, format: Format<T>): T {
  fs.writeFileSync(file, text);
  return loadVersioned(file, format);
}

test("with no file saved yet, the defaults load and nothing is written", (t) => {
  const { file, names } = folder(t);
  assert.deepEqual(loadVersioned(file, NOTES), FALLBACK);
  assert.deepEqual(names(), []);
});

test("a file of this build's version loads as it is, and is left alone", (t) => {
  const { file, names, read } = folder(t);
  const text = JSON.stringify({ version: 3, title: "Clips", pages: 4 });
  assert.deepEqual(load(file, text, NOTES), { title: "Clips", pages: 4 });
  assert.deepEqual(names(), ["notes.json"]);
  assert.equal(read("notes.json"), text);
});

test("a key this build does not know is dropped", (t) => {
  const { file } = folder(t);
  const text = JSON.stringify({ version: 3, title: "Clips", pages: 4, color: "red" });
  assert.deepEqual(load(file, text, NOTES), { title: "Clips", pages: 4 });
});

test("a setting that does not fit falls back by itself, and the others are kept", (t) => {
  const { file, names } = folder(t);
  const text = JSON.stringify({ version: 3, title: "Clips", pages: "four" });
  assert.deepEqual(load(file, text, NOTES), { title: "Clips", pages: 0 });
  assert.deepEqual(names(), ["notes.json"]);
});

test("a file with no version is version 1: it is upgraded a version at a time and saved as this build's", (t) => {
  const { file, names, read } = folder(t);
  const text = JSON.stringify({ name: "Clips" });
  assert.deepEqual(load(file, text, NOTES), { title: "Clips", pages: 1 });
  assert.deepEqual(names(), ["notes.json", "notes.v1.json"]);
  assert.deepEqual(JSON.parse(read("notes.json")), { version: 3, title: "Clips", pages: 1 });
  // The file as it was.
  assert.equal(read("notes.v1.json"), text);
});

test("an older file runs only the steps after its own version", (t) => {
  const { file, names, read } = folder(t);
  // Step 1 would turn `name` into the title, and it must not run.
  const text = JSON.stringify({ version: 2, title: "Clips", name: "Old" });
  assert.deepEqual(load(file, text, NOTES), { title: "Clips", pages: 1 });
  assert.deepEqual(names(), ["notes.json", "notes.v2.json"]);
  assert.equal(read("notes.v2.json"), text);
});

test("an upgraded file loads the same the second time, with nothing more written", (t) => {
  const { file, names } = folder(t);
  const first = load(file, JSON.stringify({ name: "Clips" }), NOTES);
  assert.deepEqual(loadVersioned(file, NOTES), first);
  assert.deepEqual(names(), ["notes.json", "notes.v1.json"]);
});

test("a file from a newer build is set aside under its version, and the defaults load", (t) => {
  const { file, names, read } = folder(t);
  const text = JSON.stringify({ version: 4, heading: "Clips" });
  assert.deepEqual(load(file, text, NOTES), FALLBACK);
  assert.deepEqual(names(), ["notes.v4.json"]);
  assert.equal(read("notes.v4.json"), text);
});

for (const [what, text] of [
  ["is not JSON", "{ title: "],
  ["is empty", ""],
  ["holds a list", "[1, 2]"],
  ["holds a bare value", "3"],
  ["has a version that is not a number", '{"version":"3","title":"Clips"}'],
  ["has a version that is not whole", '{"version":2.5,"title":"Clips"}'],
  ["has a version below 1", '{"version":0,"title":"Clips"}'],
  ["does not have the shape its version says", '{"version":3,"title":7}'],
] as const) {
  test(`a file that ${what} is set aside as broken, and the defaults load`, (t) => {
    const { file, names, read } = folder(t);
    assert.deepEqual(load(file, text, NOTES), FALLBACK);
    assert.deepEqual(names(), ["notes.broken.json"]);
    assert.equal(read("notes.broken.json"), text);
  });
}

test("a file whose upgrade fails is set aside as broken, beside the copy made before the upgrade", (t) => {
  const { file, names, read } = folder(t);
  const failing: Format<Notes> = {
    ...NOTES,
    steps: {
      ...NOTES.steps,
      2: () => {
        throw new Error("cannot upgrade");
      },
    },
  };
  const text = JSON.stringify({ name: "Clips" });
  assert.deepEqual(load(file, text, failing), FALLBACK);
  assert.deepEqual(names(), ["notes.broken.json", "notes.v1.json"]);
  assert.equal(read("notes.broken.json"), text);
});

test("a file whose upgrade does not fit the format is set aside as broken", (t) => {
  const { file, names } = folder(t);
  // Version 1 with no `name` upgrades to a file with no title.
  assert.deepEqual(load(file, JSON.stringify({ pages: 2 }), NOTES), FALLBACK);
  assert.deepEqual(names(), ["notes.broken.json", "notes.v1.json"]);
});

test("a version with no step to the next is set aside as broken", (t) => {
  const { file, names } = folder(t);
  const gap: Format<Notes> = { ...NOTES, steps: { 1: NOTES.steps[1]! } };
  assert.deepEqual(load(file, JSON.stringify({ name: "Clips" }), gap), FALLBACK);
  assert.deepEqual(names(), ["notes.broken.json", "notes.v1.json"]);
});

test("a file is saved with this build's version, and loads back as it was", (t) => {
  const { file } = folder(t);
  const saved = serialize(NOTES, { title: "Clips", pages: 4 });
  assert.deepEqual(JSON.parse(saved), { version: 3, title: "Clips", pages: 4 });
  assert.deepEqual(load(file, saved, NOTES), { title: "Clips", pages: 4 });
});

test("a save replaces the whole file and leaves nothing else behind", (t) => {
  const { file, names, read } = folder(t);
  fs.writeFileSync(file, "a much longer text than the one that replaces it");
  writeAtomic(file, "short");
  assert.equal(read("notes.json"), "short");
  assert.deepEqual(names(), ["notes.json"]);
});

// The formats as they shipped. A step that has shipped never changes, because
// installed copies have already run it: these are the files those copies hold.

test("config.json from the first version of the app, which called the clips folder `clipsFolder`", (t) => {
  const { file, read } = folder(t);
  assert.deepEqual(load(file, JSON.stringify({ clipsFolder: "D:\\Clips" }), configFormat), {
    clipsDir: "D:\\Clips",
    route: { name: "games" },
    tracks: [],
  });
  assert.deepEqual(JSON.parse(read("notes.json")), {
    version: 3,
    clipsDir: "D:\\Clips",
    route: { name: "games" },
    tracks: [],
  });
});

test("config.json from before it had a version, open on the editor", (t) => {
  const { file } = folder(t);
  const saved = {
    clipsDir: "D:\\Clips",
    route: { name: "editor", game: "Hades", clip: "D:\\Clips\\Hades\\run.mp4" },
    tracks: [{ db: -6 }, { db: 3 }],
    monoChoice: [null, false],
    window: { width: 1320, height: 860, x: 40, y: 20, maximized: false },
  };
  assert.deepEqual(load(file, JSON.stringify(saved), configFormat), {
    ...saved,
    route: { name: "editor", game: "Hades", recording: "D:\\Clips\\Hades\\run.mp4" },
  });
});

test("config.json of version 2, open on a game's page, which was the route `clips`", (t) => {
  const { file, names } = folder(t);
  const saved = { version: 2, clipsDir: "D:\\Clips", route: { name: "clips", game: "Hades" }, tracks: [] };
  assert.deepEqual(load(file, JSON.stringify(saved), configFormat), {
    clipsDir: "D:\\Clips",
    route: { name: "game", game: "Hades" },
    tracks: [],
  });
  assert.deepEqual(names(), ["notes.json", "notes.v2.json"]);
});

test("config.json of this version loads as it is, and a setting that does not fit costs only itself", (t) => {
  const { file, names } = folder(t);
  const saved = {
    version: 3,
    clipsDir: "D:\\Clips",
    route: { name: "clip", game: "Hades", clip: "D:\\Clips\\Hades\\clips\\win.mp4" },
    tracks: [{ db: -6 }, { db: "loud" }],
    gameTracks: { Hades: [{ db: 3 }, { db: "loud" }], Celeste: "quiet" },
    gameMonoChoice: { Hades: [true, "both"], Celeste: "mono" },
    effectsChoice: [null, { dehum: true }, { dehum: "on" }, "all"],
    gameEffectsChoice: { Hades: [{ dehum: false }, "on"], Celeste: 1 },
    window: { width: "wide" },
  };
  const loaded = load(file, JSON.stringify(saved), configFormat);
  assert.equal(loaded.clipsDir, "D:\\Clips");
  assert.deepEqual(loaded.route, saved.route);
  // A level that does not fit becomes 0 dB in its place.
  assert.deepEqual(loaded.tracks, [{ db: -6 }, { db: 0 }]);
  // A game whose levels do not fit has none of its own, and the other games keep theirs.
  assert.deepEqual(loaded.gameTracks, { Hades: [{ db: 3 }, { db: 0 }], Celeste: [] });
  // A toggle that does not fit is one the game does not have.
  assert.deepEqual(loaded.gameMonoChoice, { Hades: [true, null], Celeste: [] });
  // An effect that does not fit is one the track has nothing remembered for, and so are effects that do not.
  assert.deepEqual(loaded.effectsChoice, [null, { dehum: true }, { dehum: undefined }, null]);
  assert.deepEqual(loaded.gameEffectsChoice, { Hades: [{ dehum: false }, null], Celeste: [] });
  assert.equal(loaded.window, undefined);
  assert.deepEqual(names(), ["notes.json"]);
});

test("trims.json from before it had a version, which was the entries alone", (t) => {
  const { file, read } = folder(t);
  const entries = {
    "D:\\Clips\\Hades\\run.mp4": { s: 5, e: 10, m: 1763762445000, z: 1048576 },
    "D:\\Clips\\Hades\\boss.mp4": { s: 0, e: 31.5, m: 1763676602000, z: 2097152 },
  };
  assert.deepEqual(load(file, JSON.stringify(entries), trimsFormat), { clips: entries });
  assert.deepEqual(JSON.parse(read("notes.json")), { version: 3, clips: entries });
  assert.deepEqual(JSON.parse(read("notes.v1.json")), entries);
});

test("trims.json of version 2, whose every entry held a selection and no levels", (t) => {
  const { file, names, read } = folder(t);
  const saved = { version: 2, clips: { "D:\\Clips\\Hades\\run.mp4": { s: 5, e: 10, m: 1763762445000, z: 1048576 } } };
  assert.deepEqual(load(file, JSON.stringify(saved), trimsFormat), { clips: saved.clips });
  assert.deepEqual(names(), ["notes.json", "notes.v2.json"]);
  assert.deepEqual(JSON.parse(read("notes.json")), { ...saved, version: 3 });
});

test("an entry of trims.json that does not fit is dropped by itself", (t) => {
  const { file, names } = folder(t);
  const stamp = { m: 1763762445000, z: 1048576 };
  const good = {
    "a.mp4": { s: 5, e: 10, ...stamp },
    "b.mp4": { db: [-6, 3], mono: [true, false], fx: [{}, { dehum: true }], ...stamp },
  };
  const bad = { "c.mp4": { s: 5, e: 10 }, "d.mp4": "all of it" };
  const saved = { version: 3, clips: { ...good, ...bad } };
  assert.deepEqual(load(file, JSON.stringify(saved), trimsFormat), { clips: good });
  assert.deepEqual(names(), ["notes.json"]);
});

test("a mix in trims.json that does not fit is forgotten, and the recording keeps its selection", (t) => {
  const { file } = folder(t);
  const trimmed = { s: 5, e: 10, m: 1763762445000, z: 1048576 };
  const saved = {
    version: 3,
    clips: {
      "a.mp4": { ...trimmed, db: [-6, null], mono: [true, "both"], fx: [{}, "on"] },
      "b.mp4": { ...trimmed, db: "loud" },
    },
  };
  const loaded = load(file, JSON.stringify(saved), trimsFormat);
  // As the file is next saved, which leaves out what was forgotten.
  assert.deepEqual(JSON.parse(serialize(trimsFormat, loaded)), {
    version: 3,
    clips: { "a.mp4": trimmed, "b.mp4": trimmed },
  });
});
