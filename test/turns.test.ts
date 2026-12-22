// The order in which what is remembered of a recording is saved and read: docs/editor.md, "Audio" and "Trimming".

import assert from "node:assert/strict";
import { test } from "node:test";
import { turns } from "../src/main/turns.ts";

/** A job that finishes when it is told to, and writes down when it started and finished. */
function job(log: string[], name: string): { run: () => Promise<string>; finish: () => void } {
  let finish = (): void => {};
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  return {
    run: async () => {
      log.push(`${name} starts`);
      await finished;
      log.push(`${name} ends`);
      return name;
    },
    finish,
  };
}

/** Lets everything that can run now run. */
const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

test("a read asked for after a save waits for it, however long the save takes", async () => {
  const log: string[] = [];
  const inTurn = turns();
  const save = job(log, "save");
  const read = job(log, "read");
  const saved = inTurn("run.mp4", save.run);
  const got = inTurn("run.mp4", read.run);

  // The read would finish first if it were let in.
  read.finish();
  await settle();
  assert.deepEqual(log, ["save starts"]);

  save.finish();
  assert.equal(await saved, "save");
  assert.equal(await got, "read");
  assert.deepEqual(log, ["save starts", "save ends", "read starts", "read ends"]);
});

test("another recording does not wait", async () => {
  const log: string[] = [];
  const inTurn = turns();
  const slow = job(log, "run");
  const other = job(log, "boss");
  void inTurn("run.mp4", slow.run);
  const got = inTurn("boss.mp4", other.run);
  other.finish();
  assert.equal(await got, "boss");
  assert.deepEqual(log, ["run starts", "boss starts", "boss ends"]);
  slow.finish();
});

test("a job that fails does not hold up the next, and its failure reaches whoever asked for it", async () => {
  const inTurn = turns();
  const failed = inTurn("run.mp4", () => Promise.reject(new Error("the drive is gone")));
  const next = inTurn("run.mp4", () => Promise.resolve("read"));
  await assert.rejects(failed, /the drive is gone/);
  assert.equal(await next, "read");
});
