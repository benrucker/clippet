// The faders, the mono toggles and the microphone's Dehum: docs/editor.md, "Audio".

import type { Locator, Page } from "@playwright/test";
import {
  card,
  crumb,
  editorReady,
  expect,
  exportAs,
  gameCard,
  openCard,
  openRecording,
  select5To10,
  test,
} from "./app.ts";
import { CUT, GAME_HZ, HADES, HUM_HZ, MIC_HZ, NO_MIC, ROCKET_LEAGUE, toneLevel, UNCUT } from "./library.ts";

const fader = (page: Page, track: string): Locator => page.getByRole("slider", { name: `${track} volume` });
/** The mono toggles, in the order of the tracks: the game's, then the microphone's. */
const monos = (page: Page): Locator => page.getByRole("button", { name: "Mono" });
/** The Dehum toggle. Only the microphone has one. */
const dehum = (page: Page): Locator => page.getByRole("button", { name: "Dehum" });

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

test("the faders and the mono toggles are kept across a game's recordings and a relaunch", async ({ launch }) => {
  const first = await launch();
  await openRecording(first.page, ROCKET_LEAGUE, UNCUT);
  // Only the microphone starts in mono.
  await expectMix(first.page, { db: 0, mono: false }, { db: 0, mono: true });

  await changeMix(first.page);
  await expectMix(first.page, { db: -6, mono: true }, { db: 3, mono: false });
  // Hovering a fader gives its exact level.
  await expect(fader(first.page, "System audio")).toHaveAttribute("title", /^−6\.0 dB/);

  await test.step("another recording of the game opens with the same mix", async () => {
    await crumb(first.page, ROCKET_LEAGUE).click();
    await openCard(first.page, CUT);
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

/** Leaves the editor for the games page, and opens a recording from there. */
async function openFromEditor(page: Page, game: string, recording: string): Promise<void> {
  await crumb(page, "Games").click();
  await openRecording(page, game, recording);
}

test("a recording keeps its own mix, its game the last set in it, and a new game the last set anywhere", async ({
  launch,
}) => {
  /** Three mixes, each as the game's track and then the microphone's. No two share both a level and a toggle. */
  const first = [
    { db: -3, mono: false },
    { db: 3, mono: false },
  ] as const;
  const second = [
    { db: -6, mono: true },
    { db: 3, mono: false },
  ] as const;
  const third = [
    { db: -3, mono: false },
    { db: 0, mono: true },
  ] as const;

  const before = await launch();
  await openRecording(before.page, ROCKET_LEAGUE, UNCUT);
  await fader(before.page, "System audio").press("PageDown");
  await fader(before.page, "Microphone").press("PageUp");
  await monos(before.page).nth(1).click();
  await expectMix(before.page, ...first);

  await test.step("a game where no mix has been set opens with the one last set anywhere", async () => {
    await openFromEditor(before.page, HADES, NO_MIC);
    await expectMix(before.page, ...first);
    await fader(before.page, "System audio").press("PageDown");
    await monos(before.page).nth(0).click();
    await expectMix(before.page, ...second);
  });

  await test.step("a recording with no mix of its own opens with the one last set in its game", async () => {
    await openFromEditor(before.page, ROCKET_LEAGUE, CUT);
    await expectMix(before.page, ...first);
  });

  // The app reopens on that recording, which still has no mix of its own.
  await before.quit();
  const { page } = await launch();
  await editorReady(page);

  await test.step("a game keeps its mix across a relaunch", async () => {
    await expectMix(page, ...first);
    await fader(page, "Microphone").press("PageDown");
    await monos(page).nth(1).click();
    await expectMix(page, ...third);
  });

  await test.step("and so does a recording, whatever has been set in its game since", async () => {
    await openFromEditor(page, ROCKET_LEAGUE, UNCUT);
    await expectMix(page, ...first);
    await openFromEditor(page, HADES, NO_MIC);
    await expectMix(page, ...second);
  });
});

test("the microphone's Dehum toggle is kept as the rest of the mix is, and no other track has one", async ({
  launch,
}) => {
  const first = await launch();
  await openRecording(first.page, ROCKET_LEAGUE, UNCUT);
  // One toggle for two tracks, and the filter starts out.
  await expect(dehum(first.page)).toHaveCount(1);
  await expect(dehum(first.page)).toHaveAttribute("aria-pressed", "false");
  await dehum(first.page).click();
  await expect(dehum(first.page)).toHaveAttribute("aria-pressed", "true");

  await test.step("another recording of the game opens with it in", async () => {
    await crumb(first.page, ROCKET_LEAGUE).click();
    await openCard(first.page, CUT);
    await expect(dehum(first.page)).toHaveAttribute("aria-pressed", "true");
  });

  await test.step("so does a game where no mix has been set, and taking it out there is that game's alone", async () => {
    await openFromEditor(first.page, HADES, NO_MIC);
    await expect(dehum(first.page)).toHaveAttribute("aria-pressed", "true");
    await dehum(first.page).click();
    await expect(dehum(first.page)).toHaveAttribute("aria-pressed", "false");
    await openFromEditor(first.page, ROCKET_LEAGUE, UNCUT);
    await expect(dehum(first.page)).toHaveAttribute("aria-pressed", "true");
  });

  // The app reopens on that recording.
  await first.quit();
  const { page } = await launch();
  await editorReady(page);
  await expect(dehum(page)).toHaveAttribute("aria-pressed", "true");
});

test("an export with Dehum in has the microphone's hum taken out and its tone left", async ({ launch, library }) => {
  const { page } = await launch();
  await openRecording(page, ROCKET_LEAGUE, UNCUT);
  await select5To10(page);

  /** Exports the selection as `name`, and gives how loud the microphone's hum and its tone are in the clip. */
  const exported = async (name: string): Promise<Record<"hum" | "tone", number>> => {
    await exportAs(page, name);
    const clip = library.clip(ROCKET_LEAGUE, name);
    return { hum: toneLevel(clip, 0, HUM_HZ).left, tone: toneLevel(clip, 0, MIC_HZ).left };
  };

  const asRecorded = await exported("With hum");
  // The hum is there to begin with, as loud as the tone.
  expect(asRecorded.hum).toBeCloseTo(asRecorded.tone, 0);

  await openCard(page, UNCUT);
  await dehum(page).click();
  const filtered = await exported("Without hum");
  expect(filtered.hum).toBeLessThan(asRecorded.hum - 40);
  // The tone is as loud as it was, within half a dB.
  expect(filtered.tone).toBeCloseTo(asRecorded.tone, 0);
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

  /** Exports the selection as `name`, and gives how loud each tone is in the clip's one track. */
  const exported = async (name: string): Promise<Record<"game" | "mic", { left: number; right: number }>> => {
    await exportAs(page, name);
    const clip = library.clip(ROCKET_LEAGUE, name);
    return { game: toneLevel(clip, 0, GAME_HZ), mic: toneLevel(clip, 0, MIC_HZ) };
  };

  // A level is as expected when it is within half a dB.
  await test.step("as the editor opens: the game as recorded, the microphone in both ears", async () => {
    const out = await exported("Default mix");
    expect(out.game.left).toBeCloseTo(game.left, 0);
    expect(out.game.right).toBeCloseTo(game.right, 0);
    // Mono plays the average of the two ears in both, which halves a sound that was in one: 6 dB down.
    expect(out.mic.left).toBeCloseTo(mic.left - 6, 0);
    expect(out.mic.right).toBeCloseTo(mic.left - 6, 0);
  });

  await test.step("game down 6 dB, microphone up 3 dB and out of mono", async () => {
    await openCard(page, UNCUT);
    await changeMix(page);
    const out = await exported("Changed mix");
    // The game's two ears are alike, so mono leaves it as loud as it was.
    expect(out.game.left).toBeCloseTo(game.left - 6, 0);
    expect(out.game.right).toBeCloseTo(game.right - 6, 0);
    expect(out.mic.left).toBeCloseTo(mic.left + 3, 0);
    expect(out.mic.right).toBeLessThan(out.mic.left - 30);
  });
});
