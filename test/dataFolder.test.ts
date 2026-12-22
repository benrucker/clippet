// Where the app keeps its own files: docs/saved-data.md.

import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { dataFolder } from "../src/main/dataFolder.ts";

const appData = path.resolve("roaming");

test("the data folder is `clippet` in the system's app data folder, in lowercase", () => {
  assert.equal(dataFolder(appData, ""), path.join(appData, "clippet"));
  assert.equal(path.basename(dataFolder(appData, "")), "clippet");
});

test("a folder given with --user-data-dir is the data folder instead", () => {
  const given = path.resolve("throwaway");
  assert.equal(dataFolder(appData, given), given);
});

test("a folder given with --user-data-dir by a relative path is the same folder", () => {
  assert.equal(dataFolder(appData, "throwaway"), path.resolve("throwaway"));
});
