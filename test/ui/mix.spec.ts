// The faders and the mono toggles: docs/editor.md, "Audio".

import type { Locator, Page } from "@playwright/test";
import { card, crumb, editorReady, expect, gameCard, openRecording, select5To10, test } from "./app.ts";
import { CUT, GAME_HZ, MIC_HZ, ROCKET_LEAGUE, toneLevel, UNCUT } from "./library.ts";

const fader = (page: Page, track: string): Locator => page.getByRole("slider", { name: `${track} volume` });
/** The mono toggles, in the order of the tracks: the game's, then the microphone's. */
const monos = (page: Page): Locator => page.getByRole("button", { name: "Mono" });

/** What the mix panel shows: each fader's level in dB, and whether each track is in mono. */
async function expectMix(page: Page, game: { db: number; mono: boolean }, mic: { db: number; mono: boolean }) {
  await expect(fader(page, "System audio")).toHaveAttribute("aria-valuenow", String(game.db));
  await expect(fader(page, "Microphone")).toHaveAttribute("aria-valuenow", String(mic.db));
  await expect(monos(page)).toHaveCount(2);
  await expect(monos(page).nth(0)).toHaveAttribute("aria-pressed", String(game.mono));
  await expect(monos(page).nth(1)).toHaveAttribute("aria-pressed", String(mic.mono));
}

/** Turns the game down 6 dB and the microphone up 3 dB, and swaps both mono toggles. */
async function changeMix(page: Page): Promise<void> {
  await fader(page, "System audio").press("PageDown");
  await fader(page, "System audio").press("PageDown");
  await fader(page, "Microphone").press("PageUp");
  await monos(page).nth(0).click();
  await monos(page).nth(1).click();
}

test("the editor opens with its mix in place, and nothing moves afterwards", async ({ launch }) => {
  const { page } = await launch();
  await gameCard(page, ROCKET_LEAGUE).click();
  await expect(card(page, UNCUT)).toBeVisible();

  // What the editor holds at the moment it is first on the page.
  const atFirst = page.evaluate(
    () =>
      new Promise<{ faders: number; pictureWidth: number }>((resolve) => {
        const seen = new MutationObserver(() => {
          const picture = document.querySelector("video");
          if (!picture) return;
          seen.disconnect();
          resolve({
            faders: document.querySelectorAll('[role="slider"]').length,
            pictureWidth: picture.getBoundingClientRect().width,
          });
        });
        seen.observe(document.body, { childList: true, subtree: true });
      }),
  );
  await card(page, UNCUT).click();
  const first = await atFirst;
  await editorReady(page);

  expect(first.faders).toBe(2);
  await expect(page.getByRole("slider")).toHaveCount(2);
  const width = await page.locator("video").evaluate((picture) => picture.getBoundingClientRect().width);
  expect(width).toBe(first.pictureWidth);
});

test("the faders and the mono toggles are kept across recordings and a relaunch", async ({ launch }) => {
  const first = await launch();
  await openRecording(first.page, ROCKET_LEAGUE, UNCUT);
  // Only the microphone starts in mono.
  await expectMix(first.page, { db: 0, mono: false }, { db: 0, mono: true });

  await changeMix(first.page);
  await expectMix(first.page, { db: -6, mono: true }, { db: 3, mono: false });
  // Hovering a fader gives its exact level.
  await expect(fader(first.page, "System audio")).toHaveAttribute("title", /^−6\.0 dB/);

  await test.step("another recording opens with the same mix", async () => {
    await crumb(first.page, ROCKET_LEAGUE).click();
    await card(first.page, CUT).click();
    await editorReady(first.page);
    await expectMix(first.page, { db: -6, mono: true }, { db: 3, mono: false });
  });

  await first.quit();
  const { page } = await launch();
  await editorReady(page);
  await expectMix(page, { db: -6, mono: true }, { db: 3, mono: false });

  await test.step("double-clicking a fader resets it to 0 dB", async () => {
    await fader(page, "System audio").dblclick();
    await expectMix(page, { db: 0, mono: true }, { db: 3, mono: false });
  });
});

test("an export is mixed as the faders and the mono toggles are set", async ({ launch, library }) => {
  const recording = library.recording(ROCKET_LEAGUE, UNCUT);
  // As recorded: the game in both ears, the microphone in the left one only.
  const game = toneLevel(recording, 0, GAME_HZ);
  const mic = toneLevel(recording, 1, MIC_HZ);
  expect(mic.right).toBeLessThan(mic.left - 40);

  const { page } = await launch();
  await openRecording(page, ROCKET_LEAGUE, UNCUT);
  await select5To10(page);

  await test.step("as the editor opens: the game as recorded, the microphone in both ears", async () => {
    await page.getByLabel("Export as").fill("Default mix");
    await page.getByRole("button", { name: "Export", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("Default mix.mp4");

    const clip = library.clip(ROCKET_LEAGUE, "Default mix");
    const gameOut = toneLevel(clip, 0, GAME_HZ);
    const micOut = toneLevel(clip, 0, MIC_HZ);
    expect(Math.abs(gameOut.left - game.left)).toBeLessThan(0.5);
    expect(Math.abs(gameOut.right - game.right)).toBeLessThan(0.5);
    // Mono plays the average of the two ears in both, which halves a sound that was in one: 6 dB down.
    expect(Math.abs(micOut.left - (mic.left - 6))).toBeLessThan(0.5);
    expect(Math.abs(micOut.right - (mic.left - 6))).toBeLessThan(0.5);
  });

  await test.step("game down 6 dB, microphone up 3 dB and out of mono", async () => {
    await card(page, UNCUT).click();
    await editorReady(page);
    await changeMix(page);
    await page.getByLabel("Export as").fill("Changed mix");
    await page.getByRole("button", { name: "Export", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("Changed mix.mp4");

    const clip = library.clip(ROCKET_LEAGUE, "Changed mix");
    const gameOut = toneLevel(clip, 0, GAME_HZ);
    const micOut = toneLevel(clip, 0, MIC_HZ);
    // The game's two ears are alike, so mono leaves it as loud as it was.
    expect(Math.abs(gameOut.left - (game.left - 6))).toBeLessThan(0.5);
    expect(Math.abs(gameOut.right - (game.right - 6))).toBeLessThan(0.5);
    expect(Math.abs(micOut.left - (mic.left + 3))).toBeLessThan(0.5);
    expect(micOut.right).toBeLessThan(micOut.left - 30);
  });
});
