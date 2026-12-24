import { app } from "electron";
import { autoUpdater } from "electron-updater";
import type { UpdateStatus } from "@shared/types";
import { atStart, isLocalBuild, LOOKS_EVERY_MS, looksForUpdates, step, type Happened } from "./updatesState";

// Looks for a newer release when the app starts and every hour after, downloads
// it in the background, and puts it in when the app is asked to restart for it.
// docs/updates.md has the rules.

let known = atStart({ looks: false, version: app.getVersion() });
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

/** Whether this copy was built on this machine, and not by the release workflow. */
export const localBuild = (): boolean => isLocalBuild({ release: __RELEASE__ });

export function startUpdates(tell: (status: UpdateStatus) => void): void {
  announce = tell;
  if (!looksForUpdates({ packaged: app.isPackaged })) return;
  known = atStart({ looks: true, version: app.getVersion() });
  autoUpdater.logger = null;
  // A downloaded version waits for the restart that is asked for. Closing the app puts nothing in.
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.on("error", () => updateHappened({ what: "failed" }));
  autoUpdater.on("update-available", (info) => updateHappened({ what: "found", version: info.version }));
  autoUpdater.on("update-not-available", () => updateHappened({ what: "none found" }));
  autoUpdater.on("update-downloaded", (info) => updateHappened({ what: "downloaded", version: info.version }));
  updateHappened({ what: "check asked" });
  // A copy that is left open hears of a release too.
  setInterval(() => updateHappened({ what: "check asked" }), LOOKS_EVERY_MS);
}
