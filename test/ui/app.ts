// How a UI test starts the app, and what it is given to work with.
//
// Every test gets its own copy of the library (see library.ts) and its own
// data folder, so nothing it does reaches the real clips or %APPDATA%\clippet,
// and it can run while the installed app is open.
//
// The app's window is never put on the screen, so a run does not get in the way
// of whoever is at the machine. The page still renders and takes clicks and
// keys as if it were in front. `pnpm test:ui --headed` shows the window.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  _electron as electron,
  test as base,
  expect,
  type ElectronApplication,
  type Locator,
  type Page,
} from "@playwright/test";
import { IPC } from "../../src/shared/ipc.ts";
import type { UpdateStatus } from "../../src/shared/types.ts";
import { CLIP, layOut, makeMedia, type Library, type Media } from "./library.ts";

export { expect };

/** The repository. Electron runs it as its app: `main` in package.json names the build. */
const ROOT = path.resolve(__dirname, "../..");

/** The app while it runs. */
export interface App {
  /** The app's window. */
  page: Page;
  /** Sets what the folder picker answers from now on: a folder, or `null` for Cancel. The real picker never opens. */
  pickFolder: (folder: string | null) => Promise<void>;
  /** The files "Show in folder" has been asked to show. Explorer never opens. */
  shownInFolder: () => Promise<string[]>;
  /** The files the app has handed to the system to be dragged out of its window. No drag ever starts. */
  draggedOut: () => Promise<string[]>;
  /** The addresses the app has asked the browser to open. The browser never opens. */
  openedInBrowser: () => Promise<string[]>;
  /** Tells the window how far an update has got, as the app does. A test's copy never looks for one itself. */
  tellUpdate: (status: UpdateStatus) => Promise<void>;
  /** How many times the window has asked to restart for an update. A test's copy has none to put in, and stays open. */
  restartsAsked: () => Promise<number>;
  /** Quits the app as closing its window does, and waits until it is gone. */
  quit: () => Promise<void>;
}

interface Fixtures {
  /** The app has never run: its data folder is empty. Otherwise the clips folder is already chosen. */
  firstRun: boolean;
  /** This test's own copy of the library. */
  library: Library;
  /** The app's data folder, which stands in for `%APPDATA%\clippet`. It outlives a relaunch. */
  dataDir: string;
  /** Starts the app. Whatever is still running when the test ends is quit. */
  launch: () => Promise<App>;
}

interface WorkerFixtures {
  media: Media;
}

/**
 * Keeps the app's windows off the screen, and the page going all the same. A
 * window that is shown still keeps going when it is minimized or covered.
 */
async function prepareWindows(app: ElectronApplication, hidden: boolean): Promise<void> {
  await app.evaluate(({ app: electronApp, BrowserWindow }, hide) => {
    const prepare = (window: Electron.BrowserWindow): void => {
      window.webContents.setBackgroundThrottling(false);
      if (hide) window.hide();
    };
    if (hide) BrowserWindow.prototype.show = () => {};
    electronApp.on("browser-window-created", (_event, window) => prepare(window));
    BrowserWindow.getAllWindows().forEach(prepare);
  }, hidden);
}

export const test = base.extend<Fixtures, WorkerFixtures>({
  media: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright reads a fixture's needs from this pattern
    async ({}, use) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clippet-ui-"));
      await use(makeMedia(dir));
      fs.rmSync(dir, { recursive: true, force: true });
    },
    { scope: "worker" },
  ],

  firstRun: [false, { option: true }],

  library: async ({ media }, use, testInfo) => {
    await use(layOut(media, testInfo.outputPath("library")));
  },

  dataDir: async ({ firstRun, library }, use, testInfo) => {
    const dir = testInfo.outputPath("data");
    fs.mkdirSync(dir, { recursive: true });
    // Version 3 of the format, as shipped. A later build upgrades it on load, which is what it does for a real one.
    if (!firstRun)
      fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ version: 3, clipsDir: library.root }));
    await use(dir);
  },

  launch: async ({ dataDir, headless }, use, testInfo) => {
    const quits: (() => Promise<void>)[] = [];
    const traces: string[] = [];
    const pageErrors: Error[] = [];
    const mainOutput: string[] = [];

    await use(async () => {
      const app = await electron.launch({
        // Muted, because a clip starts playing as soon as it is opened.
        args: [ROOT, `--user-data-dir=${dataDir}`, "--mute-audio"],
      });
      const output = (chunk: Buffer): number => mainOutput.push(chunk.toString());
      app.process().stdout?.on("data", output);
      app.process().stderr?.on("data", output);
      await prepareWindows(app, headless);

      const shown = await app.evaluateHandle(({ shell }) => {
        const files: string[] = [];
        shell.showItemInFolder = (file) => {
          files.push(file);
        };
        return files;
      });
      const dragged = await app.evaluateHandle(({ app: electronApp, webContents }) => {
        const files: string[] = [];
        const answer = (contents: Electron.WebContents): void => {
          contents.startDrag = (item) => {
            files.push(item.file);
          };
        };
        electronApp.on("web-contents-created", (_event, contents) => answer(contents));
        webContents.getAllWebContents().forEach(answer);
        return files;
      });
      const opened = await app.evaluateHandle(({ shell }) => {
        const addresses: string[] = [];
        shell.openExternal = (address) => {
          addresses.push(address);
          return Promise.resolve();
        };
        return addresses;
      });
      const restarts = await app.evaluateHandle(({ ipcMain }, channel) => {
        const asked: number[] = [];
        ipcMain.on(channel, () => asked.push(asked.length));
        return asked;
      }, IPC.updateRestart);
      const tellUpdate: App["tellUpdate"] = (status) =>
        app.evaluate(
          ({ BrowserWindow }, [channel, told]) => {
            for (const window of BrowserWindow.getAllWindows()) window.webContents.send(channel, told);
          },
          [IPC.updateStatus, status] as const,
        );
      const pickFolder: App["pickFolder"] = (folder) =>
        app.evaluate(({ dialog }, picked) => {
          dialog.showOpenDialog = () =>
            Promise.resolve({ canceled: picked === null, filePaths: picked === null ? [] : [picked] });
        }, folder);
      await pickFolder(null);

      const trace = testInfo.outputPath(`trace-${quits.length + 1}.zip`);
      await app.context().tracing.start({ screenshots: true, snapshots: true });
      const quitting: { done?: Promise<void> } = {};
      const quit = (): Promise<void> =>
        (quitting.done ??= (async () => {
          await app.context().tracing.stop({ path: trace });
          traces.push(trace);
          await app.close();
        })());
      quits.push(quit);

      const page = await app.firstWindow();
      // The size the app first opens at, whatever the screen. CI's is 1024 by 768, which narrows the window
      // until the editor leaves things out.
      await page.setViewportSize({ width: 1320, height: 860 });
      page.on("pageerror", (error) => pageErrors.push(error));
      return {
        page,
        pickFolder,
        shownInFolder: () => shown.jsonValue(),
        draggedOut: () => dragged.jsonValue(),
        openedInBrowser: () => opened.jsonValue(),
        tellUpdate,
        restartsAsked: async () => (await restarts.jsonValue()).length,
        quit,
      };
    });

    for (const quit of quits) await quit();
    if (testInfo.status !== testInfo.expectedStatus) {
      // Open one with: pnpm exec playwright show-trace <file>
      for (const [i, file] of traces.entries()) await testInfo.attach(`trace ${i + 1}`, { path: file });
      if (mainOutput.length > 0) await testInfo.attach("main process output", { body: mainOutput.join("") });
    }
    expect(pageErrors, "errors thrown in the page").toEqual([]);
  },
});

// What is on the app's pages, as a test finds it.

const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The games page's cards, in the order they are listed. */
export const gameCards = (page: Page): Locator => page.getByRole("button", { name: /\d recordings?/ });

/** The card of the game called `name`, on the games page. */
export const gameCard = (page: Page, name: string): Locator =>
  page.getByRole("button", { name: new RegExp(`^${literal(name)}`) });

/** The cards of a game's page, on the tab that is open, in the order they are listed. */
export const cards = (page: Page): Locator => page.getByRole("main").locator(".clip-card");

/** The card of the recording or the clip called `name`, on a game's page. */
export const card = (page: Page, name: string): Locator =>
  // A clip also has a button that shows it in its folder, which is named after it too.
  page.getByRole("button", { name: new RegExp(`^(?!Show ).*${literal(name)}`) });

/** One of the two tabs of a game's page: "Recordings" or "Clips". */
export const tab = (page: Page, name: string): Locator => page.getByRole("tab", { name });

/** A link in the title bar to a page above this one: "Games", or the game's name. */
export const crumb = (page: Page, name: string): Locator =>
  page.getByRole("navigation", { name: "Location" }).getByRole("button", { name });

/** The gear in the title bar, and the settings it opens. */
export const settings = (page: Page): { gear: Locator; dialog: Locator } => ({
  gear: page.getByRole("button", { name: "Settings" }),
  dialog: page.getByRole("dialog", { name: "Settings" }),
});

/** The title bar's button that restarts the app into a downloaded version. The settings have one of the same name. */
export const updateButton = (page: Page): Locator =>
  page.getByRole("banner").getByRole("button", { name: "Restart to update" });

/** The editor's account of the selection, which reads like "0:05.00 → 0:10.00 · 5.0 s". */
export const selection = (page: Page): Locator => page.getByText(/^\d+:\d\d\.\d\d → \d+:\d\d\.\d\d · [\d.]+ s$/);

/** Where the playhead is, as the editor and the clip player write it out: "0:05.00". */
export const playhead = (page: Page): Locator => page.getByText(/^\d+:\d\d\.\d\d$/);

/** The keyboard icon at the end of the controls, and the list of keys it shows while it is pointed at. */
export const keyLegend = (page: Page): { icon: Locator; list: Locator } => ({
  icon: page.getByRole("button", { name: "Keyboard shortcuts" }),
  list: page.getByRole("tooltip"),
});

/** Resolves once the editor has read its recording, which is when the keys and the handles start to work. */
export async function editorReady(page: Page): Promise<void> {
  await expect(page.getByRole("button", { name: "Set start" })).toBeEnabled();
}

/** Opens a recording from its game's page, and waits for the editor to be ready. */
export async function openCard(page: Page, recording: string): Promise<void> {
  await card(page, recording).click();
  await editorReady(page);
}

/** Opens a recording from the games page, and waits for the editor to be ready. */
export async function openRecording(page: Page, game: string, recording: string): Promise<void> {
  await gameCard(page, game).click();
  await openCard(page, recording);
}

/** Opens the library's clip from its game's page, and waits for the player to know its length. */
export async function openClip(page: Page): Promise<void> {
  await tab(page, "Clips").click();
  await card(page, CLIP).click();
  await expect(page.getByText("/ 0:03.00")).toBeVisible();
}

/**
 * Resolves once the title bar names the clip an export saved. It is given longer than
 * other things are, because a render takes several times as long on a busy CI machine.
 */
export async function exportSaved(page: Page, name: string): Promise<void> {
  await expect(page.getByRole("status")).toContainText(`${name}.mp4`, { timeout: 30_000 });
}

/** Exports the selection as `name`, and waits for the clip to be saved. */
export async function exportAs(page: Page, name: string): Promise<void> {
  await page.getByLabel("Export as").fill(name);
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await exportSaved(page, name);
}

/** A time as the app writes one, such as "1:05.50", in seconds. */
export function clockSeconds(clock: string): number {
  const [minutes, seconds] = clock.split(":").map(Number);
  return (minutes ?? NaN) * 60 + (seconds ?? NaN);
}

/**
 * Selects 5 s to 10 s of the recording that has just opened, with the keyboard:
 * an arrow key jumps 5 s, and I and O set the start and the end at the playhead.
 */
export async function select5To10(page: Page): Promise<void> {
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("i");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("o");
  await expect(selection(page)).toHaveText("0:05.00 → 0:10.00 · 5.0 s");
}
