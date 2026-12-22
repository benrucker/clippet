// Setting a recording's start and end: docs/editor.md, "Trimming" and "Keyboard".

import type { Locator, Page } from "@playwright/test";
import { card, crumb, editorReady, expect, openRecording, selection, test } from "./app.ts";
import { CUT, ROCKET_LEAGUE, SECONDS, UNCUT } from "./library.ts";

/** Drags a handle of the timeline by `seconds` of the recording. Negative is to the left. */
async function dragHandle(page: Page, handle: Locator, seconds: number): Promise<void> {
  const grip = await handle.boundingBox();
  // The handles slide along the box they sit in, which spans the whole recording.
  const timeline = await handle.locator("..").boundingBox();
  if (!grip || !timeline) throw new Error("The timeline is not on the page");
  const x = grip.x + grip.width / 2;
  const y = grip.y + grip.height / 2;
  await handle.hover();
  await page.mouse.down();
  await page.mouse.move(x + (seconds / SECONDS) * timeline.width, y, { steps: 5 });
  await page.mouse.up();
}

/** The selection as the editor writes it out, in seconds. */
async function selected(page: Page): Promise<{ start: number; end: number }> {
  const [start, end] = (await selection(page).innerText())
    .split(" · ", 1)
    .join("")
    .split(" → ")
    .map((clock) => {
      const [minutes, seconds] = clock.split(":").map(Number);
      return (minutes ?? 0) * 60 + (seconds ?? 0);
    });
  return { start: start ?? NaN, end: end ?? NaN };
}

test("the keys, the buttons and the handles set the selection, and the recording keeps it", async ({ launch }) => {
  const { page } = await launch();
  await openRecording(page, ROCKET_LEAGUE, UNCUT);
  await expect(page.getByText("Whole recording")).toBeVisible();
  await expect(selection(page)).toHaveText("0:00.00 → 0:12.00 · 12.0 s");

  await test.step("the Set start button and the O key mark the playhead", async () => {
    await page.keyboard.press("ArrowRight");
    await page.getByRole("button", { name: "Set start" }).click();
    await expect(selection(page)).toHaveText("0:05.00 → 0:12.00 · 7.0 s");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("o");
    await expect(selection(page)).toHaveText("0:05.00 → 0:10.00 · 5.0 s");
    await expect(page.getByText("Selection", { exact: true })).toBeVisible();
  });

  await test.step("dragging a handle moves that end", async () => {
    await dragHandle(page, page.getByTitle("Drag to set the start"), -2);
    await dragHandle(page, page.getByTitle("Drag to set the end"), -1);
    const { start, end } = await selected(page);
    expect(start).toBeCloseTo(3, 1);
    expect(end).toBeCloseTo(9, 1);
  });

  const left = await selection(page).innerText();

  await test.step("another recording has its own selection", async () => {
    await crumb(page, ROCKET_LEAGUE).click();
    await card(page, CUT).click();
    await editorReady(page);
    await expect(selection(page)).toHaveText("0:00.00 → 0:12.00 · 12.0 s");
  });

  await test.step("the first recording opens as it was left", async () => {
    await crumb(page, ROCKET_LEAGUE).click();
    await card(page, UNCUT).click();
    await editorReady(page);
    await expect(selection(page)).toHaveText(left);
  });
});
