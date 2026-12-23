// The settings: docs/settings.md.

import fs from "node:fs";
import path from "node:path";
import { crumb, expect, gameCard, gameCards, settings, test } from "./app.ts";
import { HADES, layOut, ROCKET_LEAGUE } from "./library.ts";

test("the gear opens the settings on any page, and Esc and the cross close them", async ({ launch, library }) => {
  const { page } = await launch();
  const { gear, dialog } = settings(page);
  await gameCard(page, ROCKET_LEAGUE).click();

  await gear.click();
  await expect(dialog).toContainText(library.root);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await gear.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  // The page underneath is the one that was open.
  await expect(crumb(page, "Games")).toBeVisible();
});

test("changing the clips folder lists the new folder's games, and a cancelled picker changes nothing", async ({
  launch,
  library,
  media,
}, testInfo) => {
  const app = await launch();
  const { page } = app;
  const { gear, dialog } = settings(page);
  const other = layOut(media, testInfo.outputPath("other library"));
  fs.rmSync(path.join(other.root, HADES), { recursive: true });

  await gameCard(page, ROCKET_LEAGUE).click();
  await gear.click();
  const change = dialog.getByRole("button", { name: "Change" });
  await change.click();
  await expect(dialog).toContainText(library.root);

  await app.pickFolder(other.root);
  await change.click();
  await expect(dialog).toContainText(other.root);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: "Games" })).toBeVisible();
  await expect(gameCards(page)).toHaveCount(1);
});

test("the settings open the release notes and the place to report a problem in the browser", async ({ launch }) => {
  const app = await launch();
  const { gear, dialog } = settings(app.page);
  await gear.click();
  await dialog.getByRole("button", { name: "Release notes" }).click();
  await dialog.getByRole("button", { name: "Report a problem" }).click();
  await expect
    .poll(() => app.openedInBrowser())
    .toEqual(["https://github.com/benrucker/clippet/releases", "https://github.com/benrucker/clippet/issues"]);
});
