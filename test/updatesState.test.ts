// When the app updates itself, and what the settings say of it: docs/updates.md.

import assert from "node:assert/strict";
import { test } from "node:test";
import { atStart, looksForUpdates, step, type Happened, type Updates } from "../src/main/updatesState.ts";

/** What is known once each of `all` has happened, in order, to a copy that updates itself. */
const after = (...all: Happened[]): Updates =>
  all.reduce((known, happened) => step(known, happened).known, atStart(true));

const ASKED: Happened = { what: "check asked" };
const FOUND: Happened = { what: "found", version: "1.0.1" };
const DOWNLOADED: Happened = { what: "downloaded", version: "1.0.1" };
const RESTART: Happened = { what: "restart asked" };
const READY = { state: "ready", version: "1.0.1" };

test("only an installed copy built by the release workflow looks for updates", () => {
  assert.equal(looksForUpdates({ packaged: true, release: true }), true);
  // `pnpm install-app` makes this one. The latest release can be older than it.
  assert.equal(looksForUpdates({ packaged: true, release: false }), false);
  assert.equal(looksForUpdates({ packaged: false, release: true }), false);
  assert.equal(looksForUpdates({ packaged: false, release: false }), false);
});

test("a copy that does not update itself says so, and never looks", () => {
  const off = atStart(false);
  assert.deepEqual(off.status, { state: "off" });
  for (const happened of [ASKED, FOUND, DOWNLOADED, { what: "failed" } as const]) {
    const made = step(off, happened);
    assert.deepEqual(made.known.status, { state: "off" });
    assert.equal(made.check, false);
  }
  assert.equal(step(off, RESTART).restart, false);
});

test("asking for a check starts one, and with nothing newer the copy is up to date", () => {
  const made = step(atStart(true), ASKED);
  assert.equal(made.check, true);
  assert.deepEqual(made.known.status, { state: "checking" });
  assert.deepEqual(after(ASKED, { what: "none found" }).status, { state: "current" });
});

test("a newer version is downloaded, then ready, and nothing restarts by itself", () => {
  assert.deepEqual(after(ASKED, FOUND).status, { state: "downloading", version: "1.0.1" });
  const made = step(after(ASKED, FOUND), DOWNLOADED);
  assert.deepEqual(made.known.status, READY);
  assert.equal(made.restart, false);
});

test("a check that fails says so, and can be asked for again", () => {
  const failed = after(ASKED, { what: "failed" });
  assert.deepEqual(failed.status, { state: "failed" });
  assert.equal(step(failed, ASKED).check, true);
  // A download that breaks off counts the same.
  assert.deepEqual(after(ASKED, FOUND, { what: "failed" }).status, { state: "failed" });
});

test("an up to date copy can be asked to look again", () => {
  assert.equal(step(after(ASKED, { what: "none found" }), ASKED).check, true);
});

test("asking again changes nothing while a check or a download is under way, or once a version is ready", () => {
  for (const known of [after(ASKED), after(ASKED, FOUND), after(ASKED, FOUND, DOWNLOADED)]) {
    const made = step(known, ASKED);
    assert.equal(made.check, false);
    assert.equal(made.known.status, known.status);
  }
});

test("a version that is downloaded stays ready whatever fails afterwards", () => {
  assert.deepEqual(after(ASKED, FOUND, DOWNLOADED, { what: "failed" }).status, READY);
});

test("asking for a restart does it once an update is ready, and only then", () => {
  assert.equal(step(after(ASKED, FOUND, DOWNLOADED), RESTART).restart, true);
  assert.equal(step(atStart(true), RESTART).restart, false);
  assert.equal(step(after(ASKED, FOUND), RESTART).restart, false);
});

test("the app does not restart while an export is running", () => {
  assert.equal(step(after(ASKED, FOUND, DOWNLOADED, { what: "export started" }), RESTART).restart, false);
  // The update may also arrive part of the way through the export.
  assert.equal(step(after({ what: "export started" }, ASKED, FOUND, DOWNLOADED), RESTART).restart, false);
});

test("the app restarts once the export is over, and the export leaves the status as it was", () => {
  const ready = after(ASKED, FOUND, DOWNLOADED);
  const during = step(ready, { what: "export started" }).known;
  const over = step(during, { what: "export over" });
  assert.equal(during.status, ready.status);
  assert.equal(over.known.status, ready.status);
  // The export's end restarts nothing by itself.
  assert.equal(over.restart, false);
  assert.equal(step(over.known, RESTART).restart, true);
});
