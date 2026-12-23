// What the thumbnail cache keeps and drops: docs/saved-data.md, "Caches".

import fs from "node:fs";
import path from "node:path";
import { cards, crumb, expect, gameCard, gameCards, settings, tab, test } from "./app.ts";
import { HADES, layOut, NO_MIC, ROCKET_LEAGUE, UNCUT } from "./library.ts";

test("a scan drops the thumbnails of files that are gone or changed, and keeps another folder's", async ({
  launch,
  media,
  dataDir,
}, testInfo) => {
  const images = (): string[] => {
    const dir = path.join(dataDir, "thumbs");
    return fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => name.endsWith(".jpg")) : [];
  };

  const first = await launch();
  const { page } = first;
  await gameCard(page, ROCKET_LEAGUE).click();
  await expect(cards(page)).toHaveCount(2);
  await tab(page, "Clips").click();
  await expect(cards(page)).toHaveCount(2);
  // One for each of the library's five files.
  await expect.poll(() => images().length).toBe(5);
  const firstFolders = new Set(images());

  const other = layOut(media, testInfo.outputPath("other library"));
  await test.step("another folder's thumbnails are added to the first one's", async () => {
    await crumb(page, "Games").click();
    await first.pickFolder(other.root);
    const { gear, dialog } = settings(page);
    await gear.click();
    await dialog.getByRole("button", { name: "Change" }).click();
    await expect(dialog).toContainText(other.root);
    await page.keyboard.press("Escape");
    await expect(gameCards(page)).toHaveCount(2);
    // The games page shows the newest recording of each game.
    await expect.poll(() => images().length).toBe(7);
    expect(images()).toEqual(expect.arrayContaining([...firstFolders]));
  });
  const others = new Set(images().filter((name) => !firstFolders.has(name)));
  await first.quit();

  fs.rmSync(other.recording(HADES, NO_MIC));
  const later = new Date("2026-11-22T08:00:00");
  fs.utimesSync(other.recording(ROCKET_LEAGUE, UNCUT), later, later);

  const second = await launch();
  await expect(gameCards(second.page)).toHaveCount(1);
  // The recording that changed has a new thumbnail, and neither of the old ones is left.
  await expect.poll(() => images().filter((name) => !firstFolders.has(name)).length).toBe(1);
  await expect.poll(() => images().filter((name) => others.has(name))).toEqual([]);
  expect(images()).toEqual(expect.arrayContaining([...firstFolders]));
});
