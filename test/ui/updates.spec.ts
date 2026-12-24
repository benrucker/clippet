// The button that puts a downloaded version in, in the title bar and in the settings:
// docs/updates.md and docs/settings.md.
//
// A test's copy never looks for a release, so each test tells the window how far an update has got, as the
// app would. Nothing restarts either: the test counts how often the window asked to.

import { expect, exportAs, openRecording, select5To10, settings, test, updateButton } from "./app.ts";
import { ROCKET_LEAGUE, UNCUT } from "./library.ts";

test("once an update is downloaded, the title bar and the settings each offer the restart", async ({ launch }) => {
  const app = await launch();
  const { page } = app;
  const { gear, dialog } = settings(page);
  const check = dialog.getByRole("button", { name: "Check for updates" });

  // The settings say something of updates once the window has heard how far one has got.
  await gear.click();
  await expect(dialog.getByRole("status")).toBeVisible();
  await app.tellUpdate({ state: "current" });
  await expect(check).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(updateButton(page)).toBeHidden();

  await app.tellUpdate({ state: "downloading", version: "9.9.9" });
  await expect(updateButton(page)).toBeHidden();
  await app.tellUpdate({ state: "ready", version: "9.9.9" });
  // Pointing at it names the version.
  await expect(updateButton(page)).toHaveAttribute("title", /v9\.9\.9/);
  await updateButton(page).click();
  await expect.poll(app.restartsAsked).toBe(1);

  await gear.click();
  await expect(check).toBeHidden();
  await dialog.getByRole("button", { name: "Restart to update" }).click();
  await expect.poll(app.restartsAsked).toBe(2);
});

test("the title bar's button waits while the title bar shows an export", async ({ launch }) => {
  const app = await launch();
  const { page } = app;
  await openRecording(page, ROCKET_LEAGUE, UNCUT);
  await select5To10(page);
  await app.tellUpdate({ state: "ready", version: "9.9.9" });
  await expect(updateButton(page)).toBeVisible();

  await exportAs(page, "Kickoff");
  await expect(updateButton(page)).toBeHidden();
  await page.getByRole("status").getByRole("button", { name: "Dismiss" }).click();
  await expect(updateButton(page)).toBeVisible();
});
