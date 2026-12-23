// The first run: docs/library.md, "Setup" and "Persistence".

import { expect, gameCards, settings, test } from "./app.ts";
import { HADES, ROCKET_LEAGUE } from "./library.ts";

test.use({ firstRun: true });

test("a first run asks for the clips folder, lists its games, and remembers it", async ({ launch, library }) => {
  const app = await launch();
  const choose = app.page.getByRole("button", { name: "Choose clips folder" });
  await expect(choose).toBeVisible();

  await app.pickFolder(library.root);
  await choose.click();
  await expect(app.page.getByRole("heading", { name: "Games" })).toBeVisible();
  // Most recent recording first.
  await expect(gameCards(app.page)).toHaveText([
    new RegExp(`${HADES}.*1 recording`),
    new RegExp(`${ROCKET_LEAGUE}.*2 recordings`),
  ]);
  await settings(app.page).gear.click();
  await expect(settings(app.page).dialog).toContainText(library.root);

  await app.quit();
  const { page } = await launch();
  await expect(page.getByRole("heading", { name: "Games" })).toBeVisible();
  await expect(gameCards(page)).toHaveCount(2);
});
