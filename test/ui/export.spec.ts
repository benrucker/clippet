// Cutting a clip from a recording: docs/export.md.

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { card, cards, editorReady, expect, openRecording, select5To10, selection, test } from "./app.ts";
import { CLIP, CUT, probe, ROCKET_LEAGUE, UNCUT } from "./library.ts";

/** A file as it is now: what it holds and when it was last changed. */
const state = (file: string): { hash: string; changed: number } => ({
  hash: createHash("sha256").update(fs.readFileSync(file)).digest("hex"),
  changed: fs.statSync(file).mtimeMs,
});

test("an export saves the selection as a clip and leaves the recording as it was", async ({ launch, library }) => {
  const recording = library.recording(ROCKET_LEAGUE, UNCUT);
  const clip = library.clip(ROCKET_LEAGUE, "Overtime winner");
  const before = state(recording);

  const app = await launch();
  const { page } = app;
  await openRecording(page, ROCKET_LEAGUE, UNCUT);
  await select5To10(page);
  // A clip starts with its recording's name.
  await expect(page.getByLabel("Export as")).toHaveValue(UNCUT);
  await page.getByLabel("Export as").fill("Overtime winner");
  await page.getByRole("button", { name: "Export", exact: true }).click();

  await test.step("the title bar says the clip is saved, from the game's page", async () => {
    const readout = page.getByRole("status");
    await expect(readout).toContainText("Saved");
    await expect(readout).toContainText("Overtime winner.mp4");
    await expect(page.getByRole("heading", { name: ROCKET_LEAGUE })).toBeVisible();
    await readout.getByRole("button", { name: "Show in folder" }).click();
    await expect.poll(app.shownInFolder).toEqual([clip]);
  });

  await test.step("the clip is in the game's clips folder, and says where it came from", () => {
    const made = probe(clip);
    expect(Math.abs(made.duration - 5)).toBeLessThan(0.1);
    // One picture and one sound: the recording's two audio tracks are mixed into one.
    expect(made.streams).toEqual(["video", "audio"]);
    expect(made.tags).toMatchObject({
      clippet_source: `${UNCUT}.mp4`,
      clippet_in: "5.000",
      clippet_out: "10.000",
    });
    // Dated as its recording is, and nothing else is left in the folder.
    expect(fs.statSync(clip).mtimeMs).toBe(before.changed);
    expect(fs.readdirSync(path.dirname(clip)).sort()).toEqual([`${CLIP}.mp4`, "Old save.mp4", "Overtime winner.mp4"]);
  });

  await test.step("the recording is as it was", () => {
    expect(state(recording)).toEqual(before);
  });

  await test.step("the game's page shows the new clip", async () => {
    await expect(card(page, UNCUT)).toContainText("1 clip");
    await expect(page.getByText("2 recordings · 3 clips", { exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "Clips" }).click();
    await expect(card(page, "Overtime winner")).toContainText("Cut 0:05 → 0:10");
    // A clip sorts by when it was played, so the newer recording's clip comes first.
    await expect(cards(page).first()).toContainText("Overtime winner");
  });

  await test.step("the recording keeps its selection, and its timeline marks the clip", async () => {
    await page.getByRole("tab", { name: "Recordings" }).click();
    await card(page, UNCUT).click();
    await editorReady(page);
    await expect(selection(page)).toHaveText("0:05.00 → 0:10.00 · 5.0 s");
    await expect(page.getByRole("button", { name: "Overtime winner" })).toBeVisible();
  });
});

test("a clip whose name is taken gets a number after it", async ({ launch, library }) => {
  const taken = state(library.clip(ROCKET_LEAGUE, CLIP));

  const { page } = await launch();
  await openRecording(page, ROCKET_LEAGUE, CUT);
  await select5To10(page);
  await page.getByLabel("Export as").fill(CLIP);
  await page.getByLabel("Export as").press("Enter");

  await expect(page.getByRole("status")).toContainText(`${CLIP} (2).mp4`);
  expect(fs.existsSync(library.clip(ROCKET_LEAGUE, `${CLIP} (2)`))).toBe(true);
  expect(state(library.clip(ROCKET_LEAGUE, CLIP))).toEqual(taken);
});
