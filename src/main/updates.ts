import { app } from "electron";
import { autoUpdater } from "electron-updater";
import { looksForUpdates, NOTHING_KNOWN, step, type Happened } from "./updatesState";

// Looks for a newer release when the app starts, downloads it in the
// background, and puts it in when the app quits. docs/updates.md has the rules.

let known = NOTHING_KNOWN;
/** Tells the window that a version is ready. */
let announce: (version: string) => void = () => undefined;

export function updateHappened(happened: Happened): void {
  const made = step(known, happened);
  known = made.known;
  if (made.announce !== null) announce(made.announce);
  // Quietly, and then the new version opens.
  if (made.restart) autoUpdater.quitAndInstall(true, true);
}

/** The version that is downloaded and waiting, if one is. */
export const readyUpdate = (): string | null => known.ready;

export function lookForUpdates(tell: (version: string) => void): void {
  if (!looksForUpdates({ packaged: app.isPackaged, release: __RELEASE__ })) return;
  announce = tell;
  // A check fails whenever the machine is offline, and that is not worth a word.
  autoUpdater.logger = null;
  autoUpdater.on("error", () => undefined);
  autoUpdater.on("update-downloaded", (info) => updateHappened({ what: "downloaded", version: info.version }));
  void autoUpdater.checkForUpdates().catch(() => undefined);
}
