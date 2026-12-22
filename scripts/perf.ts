// pnpm perf measures playback and scrubbing on the full-resolution capture.
// pnpm perf:ui measures startup and interaction on a generated library.
// Both use the local display and history. See docs/performance.md.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  _electron as electron,
  type CDPSession,
  type ElectronApplication,
  type JSHandle,
  type Page,
} from "@playwright/test";
import { steady, protectDisplay, maySleep, sleepDisplays } from "./perfDisplay.ts";
import { measureLibrary } from "./perfLibrary.ts";
import {
  gaps,
  percentile,
  timing,
  frameStats,
  judge,
  numbersOf,
  outOfStep,
  table,
  type FrameStats,
  type Numbers,
  type Reading,
  type Unfit,
} from "./perfStats.ts";
const ROOT = path.resolve(import.meta.dirname, "..");
const CLIP = path.join(ROOT, "scripts", "fixtures", "deadlock-full.mp4");
const GAME = "Deadlock";
/** Git ignores this folder: the numbers only mean something on the machine that measured them. */
const PERF = path.join(ROOT, "perf");
/** Where the runs are kept, one a line. */
const LOG = path.join(PERF, "history.jsonl");
/** Raise it when what a run does changes. A run is only held against earlier ones that did the same. */
const EDITOR_SCENARIO = 1;
const LIBRARY_SCENARIO = 3;
const library = process.argv.includes("--ui");

/** How long the clip plays for, in seconds. */
const PLAY_SECONDS = 20;
/** Playback has started once this long has passed, in seconds. Frames dropped before then are counted apart. */
const START_SECONDS = 1;

/** A library holding the test clip alone, and a data folder that opens the app on it in the editor. */
function makeFolders(): { work: string; dataDir: string } {
  fs.mkdirSync(PERF, { recursive: true });
  const work = fs.mkdtempSync(path.join(PERF, "run-"));
  const recording = path.join(work, "library", GAME, path.basename(CLIP));
  const dataDir = path.join(work, "data");
  fs.mkdirSync(path.dirname(recording), { recursive: true });
  fs.mkdirSync(dataDir);
  // A second name for the same file, which saves copying 290 MB. The app only reads a recording.
  fs.linkSync(CLIP, recording);
  fs.writeFileSync(
    path.join(dataDir, "config.json"),
    JSON.stringify({
      version: 3,
      clipsDir: path.join(work, "library"),
      route: { name: "editor", game: GAME, recording },
    }),
  );
  return { work, dataDir };
}

/** What the page notes down while something is measured. Every time is the page's own clock, in ms. */
interface Notes {
  /** When each frame began. */
  pressed: number | null;
  frames: number[];
  /** When each picture of a drag was drawn. */
  pictures: number[];
  /** When the mouse button was let go. */
  released: number | null;
  /** When the drag's picture went away after that, leaving the video on the exact frame. */
  settled: number | null;
}

interface Recorder extends Notes {
  whenSettled: Promise<void>;
  stop: () => void;
}

/** Starts noting down the page's frames, and what a drag does. */
const record = (page: Page): Promise<JSHandle<Recorder>> =>
  page.evaluateHandle(() => {
    // The app draws a drag's pictures on this canvas, through this same context.
    const canvas = document.querySelector<HTMLCanvasElement>(".screen canvas");
    const context = canvas?.getContext("bitmaprenderer");
    if (!canvas || !context) throw new Error("The canvas a drag's picture is drawn on is not on the page");
    const draw = context.transferFromImageBitmap.bind(context);

    const state = { on: true, settle: (): void => {} };
    const press = (): void => {
      recorder.pressed = performance.now();
    };
    const release = (): void => {
      recorder.released = performance.now();
    };
    const recorder: Recorder = {
      pressed: null,
      frames: [],
      pictures: [],
      released: null,
      settled: null,
      whenSettled: new Promise((resolve) => {
        state.settle = resolve;
      }),
      stop: () => {
        state.on = false;
        window.removeEventListener("pointerdown", press, true);
        window.removeEventListener("pointerup", release, true);
        // Uncovers the context's own method again.
        Reflect.deleteProperty(context, "transferFromImageBitmap");
      },
    };
    context.transferFromImageBitmap = (bitmap) => {
      if (bitmap) recorder.pictures.push(performance.now());
      draw(bitmap);
    };
    window.addEventListener("pointerdown", press, true);
    window.addEventListener("pointerup", release, true);

    const frame = (now: number): void => {
      if (!state.on) return;
      recorder.frames.push(now);
      const settling = recorder.released !== null && recorder.settled === null && recorder.pictures.length > 0;
      if (settling && canvas.hidden) {
        recorder.settled = performance.now();
        state.settle();
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    return recorder;
  });

/** Stops a recorder, and hands over what it noted down. */
const finish = (recorder: JSHandle<Recorder>): Promise<Notes> =>
  recorder.evaluate((r) => {
    r.stop();
    return { pressed: r.pressed, frames: r.frames, pictures: r.pictures, released: r.released, settled: r.settled };
  });

/** What a stretch of the run measured, and how the page painted during it. */
interface Measurement {
  page: FrameStats;
  readings: Reading[];
}

/** How many frames the video has dropped so far, and where it is, in seconds. */
const videoNow = (page: Page): Promise<{ dropped: number; time: number }> =>
  page.evaluate(() => {
    const video = document.querySelector("video");
    if (!video) throw new Error("The video is not on the page");
    return { dropped: video.getVideoPlaybackQuality().droppedVideoFrames, time: video.currentTime };
  });

/** Plays the recording with the K key, and counts the frames the video drops. */
async function measurePlayback(page: Page, ms: number): Promise<Measurement> {
  const before = await videoNow(page);
  const recorder = await record(page);
  await page.keyboard.press("k");
  await page.waitForFunction((from) => (document.querySelector("video")?.currentTime ?? 0) > from, before.time);
  await sleep(START_SECONDS * 1000);
  const started = await videoNow(page);
  await sleep((PLAY_SECONDS - START_SECONDS) * 1000);
  const after = await videoNow(page);
  // Before the pause, so that pausing is not measured as playback.
  const { frames } = await finish(recorder);
  await page.keyboard.press("k");

  const played = after.time - before.time;
  if (played < PLAY_SECONDS * 0.9) throw new Error(`The video played ${played.toFixed(1)} s of ${PLAY_SECONDS}`);
  const stats = frameStats(frames, ms);
  return {
    page: stats,
    // The limits are the promises of docs/performance.md.
    readings: [
      {
        id: "playback.droppedAtStart",
        label: "Playback: frames dropped as it starts",
        rule: { most: 2 },
        value: started.dropped - before.dropped,
      },
      {
        id: "playback.droppedAfter",
        label: "Playback: frames dropped after that",
        rule: { most: 0 },
        value: after.dropped - started.dropped,
      },
      {
        id: "playback.longFrames",
        label: "Playback: long frames",
        rule: { drift: { better: "lower", share: 0.5, atLeast: 3 } },
        value: stats.longFrames,
      },
    ],
  };
}

const SWEEP_SECONDS = 4;
const SHAKE_SECONDS = 2;
/**
 * Where the pointer is `at` seconds into a drag, as a share of the timeline's
 * width: a slow sweep across most of the recording, then quick strokes back and forth.
 */
const scrubPath = (at: number): number =>
  at < SWEEP_SECONDS ? 0.1 + 0.8 * (at / SWEEP_SECONDS) : 0.5 + 0.4 * Math.cos(Math.PI * 4 * (at - SWEEP_SECONDS));

/** The longest a drag's picture is waited for to go away after the button is let go, in ms. */
const SETTLE_WAIT_MS = 5000;

/**
 * Presses the mouse at `grab`, drags it along the path above, and notes how the
 * page painted meanwhile. `timeline` is the box the recording is laid out along.
 *
 * The mouse is moved through `browser` and not Playwright's own mouse, which
 * runs script in the page around every move made with a button held.
 */
async function measureDrag(
  page: Page,
  browser: CDPSession,
  ms: number,
  drag: { id: string; label: string; timeline: { x: number; width: number }; grab: { x: number; y: number } },
): Promise<Measurement> {
  const { id, label, timeline, grab } = drag;
  const mouse = (type: "mouseMoved" | "mousePressed" | "mouseReleased", x: number, held: boolean): Promise<unknown> =>
    browser.send("Input.dispatchMouseEvent", {
      type,
      x,
      y: grab.y,
      button: held || type !== "mouseMoved" ? "left" : "none",
      buttons: held ? 1 : 0,
      clickCount: type === "mouseMoved" ? 0 : 1,
    });
  const seconds = SWEEP_SECONDS + SHAKE_SECONDS;

  await mouse("mouseMoved", grab.x, false);
  const recorder = await record(page);
  await mouse("mousePressed", grab.x, true);
  const began = performance.now();
  for (let at = 0; at < seconds; at = (performance.now() - began) / 1000) {
    await mouse("mouseMoved", timeline.x + timeline.width * scrubPath(at), true);
  }
  await mouse("mouseReleased", timeline.x + timeline.width * scrubPath(seconds), false);
  // The video seeks to the playhead once, and the picture goes when that frame is painted.
  await recorder.evaluate(
    (r, wait) => Promise.race([r.whenSettled, new Promise((resolve) => setTimeout(resolve, wait))]),
    SETTLE_WAIT_MS,
  );
  const { pressed, frames, pictures, released, settled } = await finish(recorder);
  if (pressed === null || released === null) throw new Error("The page never saw the mouse button let go");

  const stats = frameStats(
    frames.filter((t) => t <= released),
    ms,
  );
  const shown = pictures.filter((t) => t >= pressed && t <= released);
  const intervals = gaps([pressed, ...shown, released]);
  const dragged = (released - (frames[0] ?? released)) / 1000;
  return {
    page: stats,
    readings: [
      timing(id + ".firstMs", label + " first preview", shown.length ? (intervals[0] ?? null) : null),
      timing(id + ".p95Ms", label + " preview gap p95", percentile(intervals, 0.95)),
      timing(id + ".worstMs", label + " longest preview gap", percentile(intervals, 1)),
      {
        ...timing(
          id + ".frameMax",
          label + " worst UI frame",
          percentile(gaps(frames.filter((t) => t <= released)), 1),
        ),
        rule: {},
      },
      // The timeline never lags while the playhead or a handle is dragged.
      { id: `${id}.longFrames`, label: `${label}: long frames`, rule: { most: 0 }, value: stats.longFrames },
      // The video keeps up as well as it can.
      {
        id: `${id}.picturesPerSecond`,
        label: `${label}: pictures a second`,
        rule: { least: 1, drift: { better: "higher", share: 0.2, atLeast: 3 } },
        value: dragged > 0 ? Math.round(pictures.filter((t) => t <= released).length / dragged) : null,
      },
      {
        id: `${id}.settleMs`,
        label: `${label}: ms to the exact frame`,
        rule: { drift: { better: "lower", share: 0.3, atLeast: 40 } },
        value: settled === null ? null : Math.round(settled - released),
      },
    ],
  };
}

async function box(what: string, found: Promise<{ x: number; y: number; width: number; height: number } | null>) {
  const it = await found;
  if (!it) throw new Error(`${what} is not on the page`);
  return it;
}

type Outcome = { wokeAt: number | null } & ({ readings: Reading[] } | { problem: Unfit });

/**
 * Takes the measurements in turn, each once the page is steady. Stops at the
 * first sign that the numbers cannot be trusted.
 */
async function takeInTurn(
  page: Page,
  ms: number,
  steps: readonly (() => Promise<Measurement>)[],
  wokeAt: number | null = null,
): Promise<Outcome> {
  const [step, ...rest] = steps;
  if (!step) return { wokeAt, readings: [] };
  const rested = await steady(page, ms, wokeAt);
  if (rested.problem) return { wokeAt: rested.wokeAt, problem: rested.problem };
  const measured = await step();
  // Displays that went to sleep, or a window that got covered, part of the way through.
  const problem = outOfStep(measured.page, ms);
  if (problem) return { wokeAt: rested.wokeAt, problem };
  const later = await takeInTurn(page, ms, rest, rested.wokeAt);
  return "problem" in later ? later : { wokeAt: later.wokeAt, readings: [...measured.readings, ...later.readings] };
}

type Measured = Outcome & {
  electron: string;
  displayHz: number;
  /** The run woke the displays, and nobody has touched the machine since. */
  leftAsleep: boolean;
};

/** Runs the measurements on the app, which has just been started. */
async function measure(app: ElectronApplication): Promise<Measured> {
  await protectDisplay(app);
  const page = await app.firstWindow();
  await page.getByRole("button", { name: "Set start" }).and(page.locator(":enabled")).waitFor();
  // The recording's audio is still being read for a few seconds after it opens, and nothing on the page says when it is in.
  await sleep(5000);

  const about = await app.evaluate(({ BrowserWindow, screen }) => {
    const [window] = BrowserWindow.getAllWindows();
    const display = window ? screen.getDisplayMatching(window.getBounds()) : screen.getPrimaryDisplay();
    return { electron: process.versions.electron, displayHz: display.displayFrequency };
  });
  const ms = 1000 / about.displayHz;

  const start = page.getByTitle("Drag to set the start");
  const handle = await box("The start handle", start.boundingBox());
  // The handles slide along the box they sit in, which spans the whole recording.
  const timeline = await box("The timeline", start.locator("..").boundingBox());
  const y = timeline.y + timeline.height / 2;
  const browser = await page.context().newCDPSession(page);

  const outcome = await takeInTurn(page, ms, [
    () => measurePlayback(page, ms),
    () =>
      measureDrag(page, browser, ms, {
        id: "playheadDrag",
        label: "Playhead drag",
        timeline,
        grab: { x: timeline.x + timeline.width * scrubPath(0), y },
      }),
    () =>
      measureDrag(page, browser, ms, {
        id: "handleDrag",
        label: "Handle drag",
        timeline,
        grab: { x: handle.x + handle.width / 2, y },
      }),
  ]);

  return { ...outcome, ...about, leftAsleep: await maySleep(app, outcome.wokeAt) };
}

/** What is kept of a run. */
interface Logged {
  at: string;
  commit: string;
  /** The working tree had changes that were not committed. */
  dirty: boolean;
  electron: string;
  displayHz: number;
  scenario: number | string;
  numbers: Numbers;
}

const readLog = (): Logged[] =>
  fs.existsSync(LOG)
    ? fs
        .readFileSync(LOG, "utf-8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Logged)
    : [];

const git = (...args: string[]): string => execFileSync("git", args, { cwd: ROOT }).toString().trim();

async function editor(): Promise<Measured> {
  if (!fs.existsSync(CLIP)) throw new Error(`The test clip is not on this machine: ${CLIP}`);
  const { work, dataDir } = makeFolders();
  const app = await electron.launch({ args: [ROOT, `--user-data-dir=${dataDir}`, "--mute-audio"] });
  const measured = await measure(app).finally(async () => {
    await app.close();
    fs.rmSync(work, { recursive: true, force: true });
  });
  return measured;
}

async function main(): Promise<number> {
  const measured = library ? await measureLibrary(ROOT, PERF, LIBRARY_SCENARIO) : await editor();
  const scenario = "scenario" in measured ? measured.scenario : EDITOR_SCENARIO;
  // Displays that were asleep go back to sleep, instead of staying lit until the Windows timeout.
  if (measured.leftAsleep) sleepDisplays();

  const { electron: electronVersion, displayHz } = measured;
  const commit = git("rev-parse", "--short", "HEAD");
  const dirty = git("status", "--porcelain") !== "";
  console.log(
    `\n${commit}${dirty ? " with uncommitted changes" : ""} · Electron ${electronVersion} · ${displayHz} Hz\n`,
  );

  if ("problem" in measured) {
    console.log(`Not measured. ${measured.problem.says}`);
    console.log(
      measured.problem.kind === "busy"
        ? "Something else on the machine is taking time. Run it again when the machine is idle."
        : "The displays may be asleep, or the window may be covered. docs/performance.md has more.",
    );
    return 2;
  }

  // A run on another display, or one that did something else, says nothing about this one.
  const earlier = readLog().filter((run) => run.displayHz === displayHz && run.scenario === scenario);
  const verdicts = judge(
    measured.readings,
    earlier.map((run) => run.numbers),
  );
  console.log(table(verdicts));

  const run: Logged = {
    at: new Date().toISOString(),
    commit,
    dirty,
    electron: electronVersion,
    displayHz,
    scenario,
    numbers: numbersOf(measured.readings),
  };
  fs.appendFileSync(LOG, `${JSON.stringify(run)}\n`);

  const worse = verdicts.filter((v) => v.problem !== null).length;
  console.log(
    `\n${worse === 0 ? "All checks passed." : `${worse} ${worse === 1 ? "check" : "checks"} failed.`} Kept as run ${earlier.length + 1} in ${path.relative(ROOT, LOG)}.`,
  );
  return worse === 0 ? 0 : 1;
}

process.exitCode = await main();
