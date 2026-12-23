import { app } from "electron";
import { autoUpdater } from "electron-updater";
import type { UpdateStatus } from "@shared/types";
import { atStart, looksForUpdates, step, type Happened } from "./updatesState";

// Looks for a newer release when the app starts, downloads it in the
// background, and puts it in when the app quits. docs/updates.md has the rules.

let known = atStart(false);
/** Tells the window how far an update has got. */
let announce: (status: UpdateStatus) => void = () => undefined;

export function updateHappened(happened: Happened): void {
  const made = step(known, happened);
  const changed = made.known.status !== known.status;
  known = made.known;
  if (changed) announce(known.status);
  // A check fails whenever the machine is offline. It also reports that as an error, below.
  if (made.check) void autoUpdater.checkForUpdates().catch(() => updateHappened({ what: "failed" }));
  // Quietly, and then the new version opens.
  if (made.restart) autoUpdater.quitAndInstall(true, true);
}

export const updateStatus = (): UpdateStatus => known.status;

export function startUpdates(tell: (status: UpdateStatus) => void): void {
  announce = tell;
  if (!looksForUpdates({ packaged: app.isPackaged, release: __RELEASE__ })) return;
  known = atStart(true);
  autoUpdater.logger = null;
  autoUpdater.on("error", () => updateHappened({ what: "failed" }));
  autoUpdater.on("update-available", (info) => updateHappened({ what: "found", version: info.version }));
  autoUpdater.on("update-not-available", () => updateHappened({ what: "none found" }));
  autoUpdater.on("update-downloaded", (info) => updateHappened({ what: "downloaded", version: info.version }));
  updateHappened({ what: "check asked" });
}
