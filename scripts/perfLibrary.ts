import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { _electron as electron, type Page, type Locator } from "@playwright/test";
import { errors } from "@playwright/test";
import type { Saved } from "../src/main/trimsFormat.ts";
import { makeMedia, layOut, ROCKET_LEAGUE, UNCUT } from "../test/ui/library.ts";
import { maySleep, protectDisplay, steady } from "./perfDisplay.ts";
import { scrollDecision, scrollStats, timing, percentile, type Reading, type Unfit } from "./perfStats.ts";

const actions = { game: "Game", clips: "Clips", recordings: "Recordings", editor: "Editor", back: "Back" };
// Start at Chromium's timestamp for the real click. Wait for the destination
// and a subsequent frame, so the old page's paint cannot satisfy the probe.
async function click(page: Page, control: Locator, selector: string, id: keyof typeof actions, transition = false) {
  const label = actions[id];
  const probe = await page.evaluateHandle(
    ({ target, route }) => {
      let updated = 0,
        input = 0,
        delay = 0,
        painted = 0,
        ready = 0,
        finished = 0,
        skipped = false;
      const start = document.startViewTransition.bind(document);
      if (route) {
        document.startViewTransition = (options) => {
          const vt = start(options);
          void vt.updateCallbackDone.then(() => {
            updated = performance.now();
          });
          void vt.ready.then(
            () => {
              ready = performance.now();
            },
            () => {
              skipped = true;
            },
          );
          void vt.finished.then(() => {
            finished = performance.now();
          });
          return vt;
        };
      }
      window.addEventListener(
        "click",
        (event) => {
          input = event.timeStamp;
          delay = performance.now() - input;
          function check(): void {
            if (document.querySelector(target))
              requestAnimationFrame(() => {
                painted = performance.now();
              });
            else requestAnimationFrame(check);
          }
          requestAnimationFrame(check);
        },
        { capture: true, once: true },
      );
      return () => {
        if (!painted || (route && !finished)) return null;
        if (route) Reflect.deleteProperty(document, "startViewTransition");
        return {
          delay,
          update: updated - input,
          paint: painted - input,
          ready: skipped ? null : ready - input,
          total: finished - input,
        };
      };
    },
    { target: selector, route: transition },
  );
  await control.click();
  const result = await page.waitForFunction((read) => read(), probe);
  const data = await result.jsonValue();
  await probe.dispose();
  await result.dispose();
  if (!data) throw new Error("Missing interaction sample");
  const readings = [
    timing(id + ".input", label + " input delay", data.delay),
    timing(id + ".paint", label + (transition ? " destination DOM + frame" : " tab paint estimate"), data.paint),
  ];
  if (transition)
    readings.push(
      timing(id + ".update", label + " route committed", data.update),
      timing(id + ".ready", label + " transition ready", data.ready),
      timing(id + ".finished", label + " transition finished", data.total),
    );
  return readings;
}

// Observe the app's existing promises outside the timed sweep. Allow the
// intersection observer to deliver requests from the last two frames.
async function drain(page: Page) {
  await page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );
  const result = await page.waitForFunction(
    () => {
      const { pending, cached } = (
        window as typeof window & { thumbnailQueue: () => { pending: number; cached: number } }
      ).thumbnailQueue();
      const images = Array.from(document.querySelectorAll<HTMLImageElement>(".thumb img"));
      return pending === 0 && images.every((image) => image.complete && image.naturalWidth > 0) ? { cached } : null;
    },
    undefined,
    { polling: 100, timeout: 60000 },
  );
  const sample = await result.jsonValue();
  await result.dispose();
  if (!sample) throw new Error("Missing queue sample");
  return sample.cached;
}

const SPEED = 2000;
const HALF_MS = 2000;

// Only change the offset and record rAF times in the timed loop. Bounce
// at the bottom on short grids and retrace the same path on the way back.
async function sweep(page: Page, ms: number, phase: "cold" | "warm") {
  const frames = await page.evaluate(
    ({ speed, half }) => {
      const grid = document.querySelector("main.scroll");
      if (!grid) throw new Error("Missing grid");
      const limit = grid.scrollHeight - grid.clientHeight;
      if (limit <= 0) throw new Error("Library fits on one screen");
      grid.scrollTop = 0;
      return new Promise<number[]>((resolve) => {
        const times: number[] = [];
        const frame = (t: number): void => {
          times.push(t);
          const elapsed = Math.min(2 * half, t - (times[0] ?? t));
          const distance = (speed * Math.min(elapsed, 2 * half - elapsed)) / 1000;
          grid.scrollTop = limit - Math.abs(limit - (distance % (2 * limit)));
          if (elapsed < 2 * half) requestAnimationFrame(frame);
          else resolve(times);
        };
        requestAnimationFrame(frame);
      });
    },
    { speed: SPEED, half: HALF_MS },
  );
  return scrollStats(phase, frames, ms);
}

// Sample the same stretch separately. This pass also fills in any rows
// skipped by a hitch on the first sweep before we time the cached pass.
async function census(page: Page) {
  return page.evaluate(
    async (distance) => {
      const grid = document.querySelector("main.scroll");
      if (!grid) throw new Error("Missing grid");
      const bounds = grid.getBoundingClientRect();
      const end = Math.min(distance, grid.scrollHeight - grid.clientHeight);
      let peak = 0,
        visible = 0;
      const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      for (let y = 0; y < end + grid.clientHeight / 2; y += grid.clientHeight / 2) {
        grid.scrollTop = Math.min(end, y);
        await frame();
        await frame();
        const cards = Array.from(grid.querySelectorAll(".clip-card"));
        peak = Math.max(peak, cards.length);
        visible = Math.max(
          visible,
          cards.filter((card) => {
            const box = card.getBoundingClientRect();
            return box.top < bounds.bottom && box.bottom > bounds.top;
          }).length,
        );
      }
      if (grid.scrollTop < end * 0.95) throw new Error("Grid did not reach the sample distance");
      grid.scrollTop = 0;
      await frame();
      await frame();
      return { peak, visible };
    },
    (SPEED * HALF_MS) / 1000,
  );
}

async function measureSeeks(page: Page) {
  // Start between keyframes, so each skip needs to decode a partial GOP.
  const timeline = await page.getByTitle("Drag to set the start").locator("..").boundingBox();
  if (!timeline) throw new Error("Missing timeline");
  await page.mouse.click(timeline.x + timeline.width * 0.1, timeline.y + timeline.height / 2);
  await page.waitForFunction(() => {
    const video = document.querySelector("video");
    return video && video.currentTime > 0 && !video.seeking;
  });
  const paints: number[] = [],
    seeks: number[] = [];
  for (const key of ["l", "ArrowLeft", "ArrowRight", "j", "ArrowRight", "ArrowRight", "ArrowLeft", "ArrowLeft", "l"]) {
    const probe = await page.evaluateHandle(() => {
      const video = document.querySelector("video");
      const head = document.querySelector<HTMLElement>(".tl-playhead");
      if (!video || !head) throw new Error("Missing timeline");
      const before = head.style.transform;
      let paint = 0,
        seek = 0;
      window.addEventListener(
        "keydown",
        (event) => {
          video.addEventListener(
            "seeked",
            () => {
              seek = performance.now() - event.timeStamp;
            },
            { once: true },
          );
          function frame(): void {
            if (head?.style.transform !== before)
              requestAnimationFrame(() => {
                paint = performance.now() - event.timeStamp;
              });
            else requestAnimationFrame(frame);
          }
          requestAnimationFrame(frame);
        },
        { once: true, capture: true },
      );
      return () => (paint && seek ? { paint, seek } : null);
    });
    await page.keyboard.press(key);
    const result = await page.waitForFunction((read) => read(), probe);
    const sample = await result.jsonValue();
    if (!sample) throw new Error("Missing seek");
    paints.push(sample.paint);
    seeks.push(sample.seek);
    await result.dispose();
    await probe.dispose();
  }
  return [
    timing("key.median", "Key to playhead paint median", percentile(paints, 0.5)),
    timing("key.max", "Key to playhead paint worst", percentile(paints, 1)),
    timing("seek.max", "Key to seeked worst", percentile(seeks, 1)),
  ];
}

async function measureTrim(page: Page, data: string, recording: string): Promise<Reading> {
  const file = path.join(data, "trims.json");
  const position = await page.evaluate(() => document.querySelector("video")?.currentTime ?? 0);
  if (!(position > 0)) throw new Error("Need an interior trim point");
  const start = performance.now();
  await page.keyboard.press("i");
  const saved = (): boolean => {
    if (!fs.existsSync(file)) return false;
    const trim = (JSON.parse(fs.readFileSync(file, "utf8")) as Saved).clips[recording];
    return trim?.s !== undefined && Math.abs(trim.s - position) < 0.02;
  };
  while (!saved()) {
    if (performance.now() - start > 5000) throw new Error("Trim did not reach disk");
    await sleep(10);
  }
  const disk = performance.now() - start;
  return { ...timing("trim.disk", "Trim debounce to disk", disk), rule: { least: 750, most: 1200 } };
}

function fixture(work: string, count: number) {
  const media = makeMedia(work);
  const library = layOut(media, path.join(work, "library"));
  // NTFS limits the number of links per file.
  // Keep the named editor target at the top even with a virtualized grid.
  fs.utimesSync(media.recording, 1, 1);
  let source = media.recording;
  for (let i = 2; i < count; i++) {
    const file = library.recording(ROCKET_LEAGUE, "Capture " + i);
    if (i % 900 === 0) {
      fs.copyFileSync(media.recording, file);
      fs.utimesSync(file, 1, 1);
      source = file;
    } else fs.linkSync(source, file);
  }
  const data = path.join(work, "data");
  fs.mkdirSync(data);
  fs.writeFileSync(
    path.join(data, "config.json"),
    JSON.stringify({ version: 3, clipsDir: library.root, route: { name: "games" }, tracks: [] }),
  );
  return { data, recording: library.recording(ROCKET_LEAGUE, UNCUT) };
}

function interactions(page: Page, data: string, recording: string) {
  const back = page.getByRole("navigation", { name: "Location" }).getByRole("button", { name: ROCKET_LEAGUE });
  return [
    () => click(page, page.getByRole("tab", { name: "Clips" }), ".clip-cell", "clips"),
    () => click(page, page.getByRole("tab", { name: "Recordings" }), ".grid > button.clip-card", "recordings"),
    async () => {
      const card = page.locator(".clip-card").filter({ hasText: UNCUT });
      await card.hover();
      await sleep(250);
      const result = await click(page, card, 'button[title^="Start the clip"]:enabled', "editor", true);
      await page.waitForFunction(() => (document.querySelector("video")?.readyState ?? 0) >= 2);
      return result;
    },
    () => measureSeeks(page),
    async () => [await measureTrim(page, data, recording)],
    () => click(page, back, ".grid .clip-card", "back", true),
  ];
}

async function startup(page: Page, game: Locator, began: number, phase: string) {
  // Observe launch milestones independently. Waiting for paint first
  // would include paint timing delivery in both host-side numbers.
  const [cardMs, thumbMs, painted] = await Promise.all([
    game.waitFor({ timeout: 20000 }).then(() => performance.now() - began),
    game
      .locator("img.is-loaded")
      .waitFor({ timeout: 20000 })
      .then(() => performance.now() - began),
    page
      .waitForFunction(() => performance.getEntriesByName("first-contentful-paint").length > 0)
      .catch((error: unknown) => {
        if (error instanceof errors.TimeoutError) return null;
        throw error;
      }),
  ]);
  if (!painted) return null;
  const readings: Reading[] = [];
  readings.push(timing(phase + ".games", phase + " launch to game card", cardMs, 100));
  readings.push(timing(phase + ".thumb", phase + " launch to thumbnail", thumbMs, 100));
  readings.push(
    timing(
      phase + ".fcp",
      phase + " renderer first contentful paint",
      await page.evaluate(() => performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? null),
    ),
  );
  return readings;
}

export async function measureLibrary(root: string, perf: string, version: number) {
  const count = Number(process.env.CLIPPET_PERF_CARDS ?? 240);
  if (!Number.isInteger(count) || count < 50 || count > 10000) throw new Error("Use 50 to 10000 recording cards");
  fs.mkdirSync(perf, { recursive: true });
  const work = fs.mkdtempSync(path.join(perf, "library-"));
  try {
    const { data, recording } = fixture(work, count);
    const readings: Reading[] = [];
    let wokeAt: number | null = null;
    for (const phase of ["fresh", "warm"]) {
      const began = performance.now();
      const app = await electron.launch({ args: [root, "--user-data-dir=" + data, "--mute-audio"] });
      try {
        await protectDisplay(app);
        const page = await app.firstWindow();
        page.setDefaultTimeout(15000);
        const about = await app.evaluate(({ BrowserWindow, screen }) => {
          const win = BrowserWindow.getAllWindows()[0];
          if (!win) throw new Error("Missing window");
          return {
            electron: process.versions.electron,
            displayHz: screen.getDisplayMatching(win.getBounds()).displayFrequency,
          };
        });
        const viewport = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio].join("x"));
        const scenario = ["library", version, count, viewport].join("-");
        const ms = 1000 / about.displayHz;
        const finish = async (problem: Unfit | null) => ({
          ...about,
          scenario,
          leftAsleep: await maySleep(app, wokeAt),
          ...(problem ? { problem } : { readings }),
        });
        const game = page.locator(".game-card").filter({ hasText: ROCKET_LEAGUE });
        const launch = await startup(page, game, began, phase);
        if (!launch) return await finish({ kind: "out of step", says: "No first contentful paint within 15 seconds." });
        readings.push(...launch);
        const rest = async () => {
          await drain(page);
          const result = await steady(page, ms, wokeAt);
          wokeAt = result.wokeAt;
          return result.problem;
        };
        const problem = await rest();
        if (problem) return await finish(problem);
        if (phase === "fresh") continue;
        await page.emulateMedia({ reducedMotion: "no-preference" });
        readings.push(...(await click(page, game, ".grid .clip-card", "game", true)));
        const beforeCold = await rest();
        if (beforeCold) return await finish(beforeCold);
        const initial = await drain(page);
        const cold = await sweep(page, ms, "cold");
        const { peak, visible } = await census(page);
        const beforeWarm = await rest();
        if (beforeWarm) return await finish(beforeWarm);
        const cached = await drain(page);
        const warm = await sweep(page, ms, "warm");
        const after = await drain(page);
        readings.push(
          ...cold.readings,
          ...warm.readings,
          { id: "grid.visible", label: "Peak visible recording cards", value: visible, rule: { least: 1 } },
          {
            id: "grid.peak",
            label: "Peak mounted recording cards",
            value: peak,
            rule: { least: 1, drift: { better: "lower", share: 0.2, atLeast: 5 } },
          },
          { id: "grid.new", label: "New thumbnail records on first pass", value: cached - initial, rule: {} },
          {
            id: "grid.misses",
            label: "New thumbnail records on cached pass",
            value: after - cached,
            rule: { most: 0 },
          },
        );
        const steps = interactions(page, data, recording);
        for (const step of steps) {
          const issue = await rest();
          if (issue) return await finish(issue);
          readings.push(...(await step()));
        }
        const sweeps = [cold.stats, warm.stats];
        if (scrollDecision(sweeps, ms) === "recheck") {
          await page.getByRole("navigation", { name: "Location" }).getByRole("button", { name: "Games" }).click();
          await game.waitFor();
          await page.waitForFunction(() => !document.documentElement.dataset.nav);
          const decision = scrollDecision(sweeps, ms, await rest());
          if (typeof decision === "object") return await finish(decision);
        }
        return await finish(null);
      } finally {
        await app.close();
      }
    }
    throw new Error("Missing warm launch");
  } finally {
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  }
}
