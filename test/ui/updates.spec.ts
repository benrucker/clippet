// The button that puts a downloaded version in, in the title bar and in the settings:
// docs/updates.md and docs/settings.md.
//
// A test's copy never looks for a release, so each test tells the window how far an update has got, as the
// app would. Nothing restarts either: the test counts how often the window asked to. The copy is a local
// build, so its buttons say that the release would replace it.

import { expect, exportAs, openRecording, select5To10, settings, test, updateButton } from "./app.ts";
import { ROCKET_LEAGUE, UNCUT } from "./library.ts";

test("once an update is downloaded, the title bar and the settings each offer the restart", async ({ launch }) => {
  const app = await launch();
  const { page } = app;
  const { gear, dialog } = settings(page);
  const check = dialog.getByRole("button", { name: "Check for updates" });

  await gear.click();
  // The window asks how far an update has got as it opens, and that answer can come in after what it is told here.
  await expect(async () => {
    await app.tellUpdate({ state: "current" });
    await expect(check).toBeVisible({ timeout: 500 });
  }).toPass();
  await page.keyboard.press("Escape");
  await expect(updateButton(page)).toBeHidden();

  await app.tellUpdate({ state: "downloading", version: "9.9.9" });
  await expect(updateButton(page)).toBeHidden();
  await app.tellUpdate({ state: "ready", version: "9.9.9" });
  // Pointing at it names the version, and says that this copy is a local build.
  await expect(updateButton(page)).toHaveAttribute("title", /local build.*v9\.9\.9/i);
  await updateButton(page).click();
  await expect.poll(app.restartsAsked).toBe(1);

  await gear.click();
  await expect(check).toBeHidden();
  const restart = dialog.getByRole("button", { name: "Restart to update" });
  await expect(restart).toHaveAttribute("title", /local build.*v9\.9\.9/i);
  await restart.click();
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
