// The games page, a game's page and the clip player: docs/library.md.

import { card, cards, crumb, editorReady, expect, gameCard, gameCards, openClip, selection, tab, test } from "./app.ts";
import { CLIP, CUT, HADES, NO_MIC, ORPHAN, ROCKET_LEAGUE, UNCUT } from "./library.ts";

test("the games page lists the games, most recent first, and warns of a silent mic", async ({ launch }) => {
  const { page } = await launch();
  await expect(page.getByText("2 games · 3 recordings")).toBeVisible();
  await expect(gameCards(page)).toHaveText([
    new RegExp(`${HADES}.*1 recording`),
    new RegExp(`${ROCKET_LEAGUE}.*2 recordings`),
  ]);

  // The newest recording of all is Hades', and its microphone track is silent.
  const warning = page.getByRole("alert");
  await expect(warning).toContainText("Your mic might not be recording.");
  await expect(warning).toContainText(HADES);

  await warning.getByRole("button", { name: "Show recording" }).click();
  await expect(page.getByRole("heading", { name: HADES })).toBeVisible();
  await expect(card(page, NO_MIC)).toContainText("No mic audio");
});

test("a game's page shows its recordings and its clips on two tabs", async ({ launch }) => {
  const { page } = await launch();
  await gameCard(page, ROCKET_LEAGUE).click();
  await expect(page.getByRole("heading", { name: ROCKET_LEAGUE })).toBeVisible();
  await expect(page.getByText("2 recordings · 2 clips", { exact: true })).toBeVisible();

  const recordings = tab(page, "Recordings");
  const clips = tab(page, "Clips");
  await expect(recordings).toHaveAttribute("aria-selected", "true");

  await test.step("recordings, most recent first, with how many clips each was cut into", async () => {
    await expect(cards(page)).toHaveText([new RegExp(UNCUT), new RegExp(CUT)]);
    await expect(card(page, CUT)).toContainText("1 clip");
    await expect(card(page, UNCUT)).not.toContainText("clip");
  });

  await test.step("Uncut leaves only the recordings still to go through", async () => {
    const which = page.getByRole("group", { name: "Which recordings to show" });
    await expect(which.getByRole("button", { name: "Uncut" })).toHaveText("Uncut 1");
    await which.getByRole("button", { name: "Uncut" }).click();
    await expect(cards(page)).toHaveText([new RegExp(UNCUT)]);
    await which.getByRole("button", { name: "All" }).click();
    await expect(cards(page)).toHaveCount(2);
  });

  await test.step("clips, each with the part it holds or that its recording is gone", async () => {
    await clips.click();
    await expect(cards(page)).toHaveText([new RegExp(CLIP), new RegExp(ORPHAN)]);
    await expect(card(page, CLIP)).toContainText("Cut 0:02 → 0:05");
    await expect(card(page, ORPHAN)).toContainText("No recording");
  });

  await test.step("the tab is remembered when the page is opened again", async () => {
    await crumb(page, "Games").click();
    await gameCard(page, ROCKET_LEAGUE).click();
    await expect(clips).toHaveAttribute("aria-selected", "true");
    await expect(cards(page)).toHaveCount(2);
  });
});

test("dragging a clip's card hands its file to the system, and does not open it", async ({ launch, library }) => {
  const app = await launch();
  const { page } = app;
  await gameCard(page, ROCKET_LEAGUE).click();
  await tab(page, "Clips").click();

  const box = await card(page, CLIP).boundingBox();
  if (!box) throw new Error("the clip's card is not on the page");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 40, { steps: 6 });
  await expect.poll(app.draggedOut).toEqual([library.clip(ROCKET_LEAGUE, CLIP)]);
  await page.mouse.up();

  // Letting go did not count as a click on the card. The wait outlasts a page change, which is animated.
  await page.waitForTimeout(500);
  await expect(tab(page, "Clips")).toHaveAttribute("aria-selected", "true");
  // A click still does.
  await openClip(page);
});

test("a clip opens in the player, which opens its recording with that part selected", async ({ launch }) => {
  const app = await launch();
  const { page } = app;
  await gameCard(page, ROCKET_LEAGUE).click();
  await openClip(page);
  await expect(page.getByText(`${CUT} · 0:02 → 0:05`)).toBeVisible();

  await page.getByRole("button", { name: "Show in folder" }).click();
  await expect.poll(app.shownInFolder).toHaveLength(1);

  await page.getByRole("button", { name: "Open recording" }).click();
  await editorReady(page);
  await expect(selection(page)).toHaveText("0:02.00 → 0:05.00 · 3.0 s");
});
