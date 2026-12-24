// When the app updates itself, and what the settings say of it: docs/updates.md.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  atStart,
  isLocalBuild,
  isNewer,
  looksForUpdates,
  step,
  type Happened,
  type Updates,
} from "../src/main/updatesState.ts";

/** A copy of version 1.0.0 that looks for updates, as it starts. */
const LOOKS = atStart({ looks: true, version: "1.0.0" });

/** What is known once each of `all` has happened, in order, to that copy. */
const after = (...all: Happened[]): Updates => all.reduce((known, happened) => step(known, happened).known, LOOKS);

const ASKED: Happened = { what: "check asked" };
const FOUND: Happened = { what: "found", version: "1.0.1" };
const DOWNLOADED: Happened = { what: "downloaded", version: "1.0.1" };
const RESTART: Happened = { what: "restart asked" };
const READY = { state: "ready", version: "1.0.1" };

test("an installed copy looks for updates, and one run from source does not", () => {
  // A release's installer and `pnpm install-app` both make an installed copy.
  assert.equal(looksForUpdates({ packaged: true }), true);
  // `pnpm dev`.
  assert.equal(looksForUpdates({ packaged: false }), false);
});

test("only a copy the release workflow built is not a local build", () => {
  assert.equal(isLocalBuild({ release: false }), true);
  assert.equal(isLocalBuild({ release: true }), false);
});

test("a version is newer only when its number is higher", () => {
  assert.equal(isNewer("1.0.1", "1.0.0"), true);
  assert.equal(isNewer("1.1.0", "1.0.9"), true);
  assert.equal(isNewer("2.0.0", "1.9.9"), true);
  // By number, not by spelling.
  assert.equal(isNewer("1.10.0", "1.9.0"), true);
  assert.equal(isNewer("1.0.0", "1.0.0"), false);
  assert.equal(isNewer("1.0.0", "1.0.1"), false);
  assert.equal(isNewer("1.9.0", "1.10.0"), false);
  assert.equal(isNewer("0.9.9", "1.0.0"), false);
  // One that cannot be read is not known to be newer.
  assert.equal(isNewer("1.0.1-beta.1", "1.0.0"), false);
  assert.equal(isNewer("latest", "1.0.0"), false);
});

test("a release that is no newer than the copy is never downloaded or offered", () => {
  // A local build can be as new as the latest release, or ahead of it.
  for (const version of ["1.0.0", "0.9.0"]) {
    const found = step(after(ASKED), { what: "found", version });
    assert.deepEqual(found.known.status, { state: "current" });
    // Even if it arrives downloaded all the same.
    const downloaded = step(found.known, { what: "downloaded", version });
    assert.deepEqual(downloaded.known.status, { state: "current" });
    assert.equal(step(downloaded.known, RESTART).restart, false);
  }
});

test("a copy that does not update itself says so, and never looks", () => {
  const off = atStart({ looks: false, version: "1.0.0" });
  assert.deepEqual(off.status, { state: "off" });
  for (const happened of [ASKED, FOUND, DOWNLOADED, { what: "failed" } as const]) {
    const made = step(off, happened);
    assert.deepEqual(made.known.status, { state: "off" });
    assert.equal(made.check, false);
  }
  assert.equal(step(off, RESTART).restart, false);
});

test("asking for a check starts one, and with nothing newer the copy is up to date", () => {
  const made = step(LOOKS, ASKED);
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
  assert.equal(step(LOOKS, RESTART).restart, false);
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
