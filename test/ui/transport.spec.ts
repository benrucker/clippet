// The controls under the picture, in the editor and in the clip player:
// docs/editor.md, "Video", "Trimming" and "Keyboard", and docs/library.md, "Playing a clip".

import type { Page } from "@playwright/test";
import {
  card,
  crumb,
  expect,
  gameCard,
  keyLegend,
  openRecording,
  playhead,
  select5To10,
  selection,
  test,
} from "./app.ts";
import { CLIP, ROCKET_LEAGUE, UNCUT } from "./library.ts";

/** Where the playhead is, in seconds. */
async function playheadSeconds(page: Page): Promise<number> {
  const [minutes, seconds] = (await playhead(page).innerText()).split(":").map(Number);
  return (minutes ?? NaN) * 60 + (seconds ?? NaN);
}

/** Opens the clip from its game's page. */
async function openClip(page: Page): Promise<void> {
  await page.getByRole("tab", { name: "Clips" }).click();
  await card(page, CLIP).click();
  await expect(page.getByText("/ 0:03.00")).toBeVisible();
}

test("Play from start plays the selection from its start", async ({ launch }) => {
  const { page } = await launch();
  await openRecording(page, ROCKET_LEAGUE, UNCUT);
  await select5To10(page);
  // Setting the end left the playhead on it, paused.
  await expect(playhead(page)).toHaveText("0:10.00");

  await page.getByRole("button", { name: "Play from start" }).click();
  await expect.poll(() => playheadSeconds(page), "it plays on from 5 s").toBeGreaterThan(5);
  expect(await playheadSeconds(page)).toBeLessThan(10);

  await test.step("while it plays, it starts over", async () => {
    await expect.poll(() => playheadSeconds(page)).toBeGreaterThan(6);
    await page.getByRole("button", { name: "Play from start" }).click();
    expect(await playheadSeconds(page)).toBeLessThan(6);
    await expect.poll(() => playheadSeconds(page), "it is still playing").toBeGreaterThan(5.2);
  });
});

test("Play from start plays a clip from its start", async ({ launch }) => {
  const { page } = await launch();
  await gameCard(page, ROCKET_LEAGUE).click();
  await openClip(page);
  // The clip plays as it opens. A jump past its end leaves it stopped there.
  await page.keyboard.press("ArrowRight");
  await expect(playhead(page)).toHaveText("0:03.00");

  await page.getByRole("button", { name: "Play from start" }).click();
  await expect.poll(() => playheadSeconds(page)).toBeLessThan(3);
  await expect.poll(() => playheadSeconds(page), "it plays on from the start").toBeGreaterThan(0);
});

test("the keyboard icon lists the keys while it is pointed at", async ({ launch }) => {
  const { page } = await launch();

  await test.step("in the editor, with the keys that set the start and end", async () => {
    await openRecording(page, ROCKET_LEAGUE, UNCUT);
    const { icon, list } = keyLegend(page);
    await expect(list).toBeHidden();
    await icon.hover();
    await expect(list).toBeVisible();
    await expect(list.getByRole("definition")).toHaveText([
      "Play / pause",
      "Back / forward 10 s",
      "Back / forward 5 s",
      "Set start / end",
    ]);
    await expect(list.getByRole("term")).toHaveText(["SpaceK", "JL", "←→", "IO"]);
    await page.getByRole("button", { name: "Set start" }).hover();
    await expect(list).toBeHidden();
  });

  await test.step("in the clip player, without them", async () => {
    await crumb(page, ROCKET_LEAGUE).click();
    await openClip(page);
    const { icon, list } = keyLegend(page);
    await icon.hover();
    await expect(list.getByRole("definition")).toHaveText([
      "Play / pause",
      "Back / forward 10 s",
      "Back / forward 5 s",
    ]);
  });
});

test("a narrow window leaves out the selection's figures, and cuts no control off", async ({ launch }) => {
  const { page } = await launch();
  await openRecording(page, ROCKET_LEAGUE, UNCUT);
  await expect(selection(page)).toBeVisible();

  // The narrowest the window goes.
  await page.setViewportSize({ width: 980, height: 640 });
  await expect(selection(page)).toBeHidden();
  const last = await keyLegend(page).icon.boundingBox();
  const mixer = await page.getByRole("heading", { name: "Mix" }).boundingBox();
  if (!last || !mixer) throw new Error("The editor is not on the page");
  expect(last.x + last.width, "the row ends before the mixer starts").toBeLessThan(mixer.x);
});
