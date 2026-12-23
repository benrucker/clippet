// When the app updates itself: docs/updates.md.

import assert from "node:assert/strict";
import { test } from "node:test";
import { looksForUpdates, NOTHING_KNOWN, step, type Happened, type Updates } from "../src/main/updatesState.ts";

/** What is known after each of `all` has happened, in order. */
const after = (...all: Happened[]): Updates =>
  all.reduce((known, happened) => step(known, happened).known, NOTHING_KNOWN);

const DOWNLOADED: Happened = { what: "downloaded", version: "1.0.1" };
const ASKED: Happened = { what: "restart asked" };

test("only an installed copy built by the release workflow looks for updates", () => {
  assert.equal(looksForUpdates({ packaged: true, release: true }), true);
  // `pnpm install-app` makes this one. The latest release can be older than it.
  assert.equal(looksForUpdates({ packaged: true, release: false }), false);
  assert.equal(looksForUpdates({ packaged: false, release: true }), false);
  assert.equal(looksForUpdates({ packaged: false, release: false }), false);
});

test("the window is told of a version once it is downloaded, and nothing restarts by itself", () => {
  const made = step(NOTHING_KNOWN, DOWNLOADED);
  assert.equal(made.announce, "1.0.1");
  assert.equal(made.restart, false);
  assert.equal(made.known.ready, "1.0.1");
});

test("asking for a restart does it once an update is ready", () => {
  assert.equal(step(after(DOWNLOADED), ASKED).restart, true);
});

test("asking for a restart with nothing downloaded does nothing", () => {
  assert.equal(step(NOTHING_KNOWN, ASKED).restart, false);
});

test("the app does not restart while an export is running", () => {
  assert.equal(step(after(DOWNLOADED, { what: "export started" }), ASKED).restart, false);
  // The update may also arrive part of the way through the export.
  assert.equal(step(after({ what: "export started" }, DOWNLOADED), ASKED).restart, false);
});

test("the app restarts once the export is over", () => {
  const known = after(DOWNLOADED, { what: "export started" }, { what: "export over" });
  assert.equal(step(known, ASKED).restart, true);
});

test("an export leaves the downloaded update ready", () => {
  const known = after(DOWNLOADED, { what: "export started" }, { what: "export over" });
  assert.equal(known.ready, "1.0.1");
  assert.equal(step(known, { what: "export started" }).announce, null);
});
