// Closing the app and opening it again: docs/library.md, "Back and forward" and "Persistence".

import fs from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { expect, gameCards, openRecording, select5To10, selection, test } from "./app.ts";
import { ROCKET_LEAGUE, UNCUT } from "./library.ts";

/** Presses one of the mouse's thumb buttons, which step back and forward through the pages. */
async function thumbButton(page: Page, button: "back" | "forward"): Promise<void> {
  // Playwright's own mouse has no thumb buttons, so the press goes straight to the browser.
  const browser = await page.context().newCDPSession(page);
  const press = { x: 400, y: 300, button, buttons: button === "back" ? 8 : 16, clickCount: 1 };
  await browser.send("Input.dispatchMouseEvent", { type: "mousePressed", ...press });
  await browser.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...press, buttons: 0 });
  await browser.detach();
}

test("the app reopens on the page it was closed on, and Back walks up from it", async ({
  launch,
  library,
  dataDir,
}) => {
  const first = await launch();
  await openRecording(first.page, ROCKET_LEAGUE, UNCUT);
  await select5To10(first.page);
  // A change to the selection is saved a moment after it is made, and the file is made with the first one.
  const trims = path.join(dataDir, "trims.json");
  await expect
    .poll(() => (fs.existsSync(trims) ? fs.readFileSync(trims, "utf-8") : ""), { intervals: [100] })
    .toContain(JSON.stringify(library.recording(ROCKET_LEAGUE, UNCUT)));
  await first.quit();

  const { page } = await launch();
  await expect(page.getByRole("navigation", { name: "Location" })).toHaveText(`Games/${ROCKET_LEAGUE}/${UNCUT}`);
  await expect(selection(page)).toHaveText("0:05.00 → 0:10.00 · 5.0 s");

  await thumbButton(page, "back");
  await expect(page.getByRole("heading", { name: ROCKET_LEAGUE })).toBeVisible();
  await thumbButton(page, "back");
  await expect(page.getByRole("heading", { name: "Games" })).toBeVisible();
  await thumbButton(page, "forward");
  await expect(page.getByRole("heading", { name: ROCKET_LEAGUE })).toBeVisible();
});

test("a recording that is gone reopens on its game's page", async ({ launch, library }) => {
  const first = await launch();
  await openRecording(first.page, ROCKET_LEAGUE, UNCUT);
  await first.quit();
  fs.rmSync(library.recording(ROCKET_LEAGUE, UNCUT));

  const { page } = await launch();
  await expect(page.getByRole("heading", { name: ROCKET_LEAGUE })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Recordings" })).toHaveText("Recordings 1");

  await page.getByRole("button", { name: "Games" }).first().click();
  await expect(gameCards(page)).toHaveCount(2);
});
