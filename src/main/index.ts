import path from "node:path";
import { app, BrowserWindow, dialog, ipcMain, Menu, screen, shell } from "electron";
import { effectsSchema } from "@shared/configSchema";
import { errorMessage } from "@shared/errors";
import { IPC } from "@shared/ipc";
import { INK, PAPER } from "@shared/palette";
import type { AppLink, ExportRequest, Library, ProbeResult, RendererConfig } from "@shared/types";
import { flushConfig, getConfig, isClipPath, loadConfig, updateConfig } from "./config";
import { dataFolder } from "./dataFolder";
import { dragOut } from "./dragOut";
import { bestEncoder, detectEncoders } from "./encoders";
import { cancelExport, exportClip } from "./exporter";
import { isInside, scanLibrary } from "./library";
import { flushOrigins } from "./origins";
import { probeOnce } from "./probe";
import { installProtocol, registerScheme } from "./protocol";
import { ensureThumb, flushThumbs, pruneThumbs } from "./thumbs";
import { flushTrims, getRemembered, pruneTrims, setMix, setTrim } from "./trims";
import { localBuild, startUpdates, updateHappened, updateStatus } from "./updates";
import { isRecord } from "./versioned";

// Name the data folder before anything reads a path, since reading one can create it under the default name,
// and before the single-instance lock, which is kept by folder. Chromium's own files go in the same folder.
app.setPath("userData", dataFolder(app.getPath("appData"), app.commandLine.getSwitchValue("user-data-dir")));

registerScheme();
// The mixer's AudioContext should run without waiting for a click.
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

/** The pages the app opens in the browser. The window names one, and never passes an address. */
const LINKS: Record<AppLink, string> = {
  releases: "https://github.com/benrucker/clippet/releases",
  issues: "https://github.com/benrucker/clippet/issues",
};

let win: BrowserWindow | null = null;
/** A scan kicked off before the window exists, so the first paint has data sooner. */
let warmScan: Promise<Library | null> | null = null;

function scan(): Promise<Library | null> {
  const root = getConfig().clipsDir;
  if (!root) return Promise.resolve(null);
  return scanLibrary(root).then(
    (library) => {
      void pruneTrims(root, new Set(library.games.flatMap((g) => g.recordings.map((r) => r.path))));
      void pruneThumbs(
        library.games.flatMap((g) => [...g.recordings, ...g.clips]),
        (file) => isInside(root, file),
      );
      return library;
    },
    () => null,
  );
}

function restoredBounds(): Electron.BrowserWindowConstructorOptions {
  const saved = getConfig().window;
  if (!saved) return { width: 1320, height: 860 };
  const { width, height, x, y } = saved;
  if (x === undefined || y === undefined) return { width, height };
  // Only reuse the position if that spot is still on a connected display.
  const area = screen.getDisplayMatching({ x, y, width, height }).workArea;
  const visible =
    x + width > area.x + 80 && x < area.x + area.width - 80 && y >= area.y - 10 && y < area.y + area.height - 80;
  return visible ? { width, height, x, y } : { width, height };
}

function saveBounds(): void {
  if (!win || win.isDestroyed() || win.isMinimized()) return;
  const maximized = win.isMaximized();
  const b = maximized ? win.getNormalBounds() : win.getBounds();
  updateConfig({ window: { width: b.width, height: b.height, x: b.x, y: b.y, maximized } });
}

function createWindow(): void {
  win = new BrowserWindow({
    ...restoredBounds(),
    minWidth: 980,
    minHeight: 640,
    show: false,
    backgroundColor: PAPER,
    title: "Clippet",
    titleBarStyle: "hidden",
    titleBarOverlay: { color: PAPER, symbolColor: INK, height: 40 },
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  if (getConfig().window?.maximized) win.maximize();

  win.once("ready-to-show", () => win?.show());
  win.on("close", saveBounds);
  win.on("closed", () => {
    win = null;
  });

  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  if (!app.isPackaged) {
    win.webContents.on("before-input-event", (_e, input) => {
      if (input.type === "keyDown" && input.key === "F12") win?.webContents.toggleDevTools();
    });
  }

  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) void win.loadURL(devUrl);
  else void win.loadFile(path.join(__dirname, "../renderer/index.html"));
}

/** Shows a render's progress on the taskbar button, where it can be seen with the window minimized. */
function showTaskbarProgress(fraction: number | null): void {
  if (!win || win.isDestroyed()) return;
  // Below zero takes the bar away. Above one makes it pulse, for a render that has not reported yet.
  win.setProgressBar(fraction === null ? -1 : fraction > 0 ? fraction : 2);
}

function registerIpc(): void {
  ipcMain.on(IPC.configGet, (e) => {
    e.returnValue = getConfig();
  });

  ipcMain.on(IPC.appVersion, (e) => {
    e.returnValue = app.getVersion();
  });

  ipcMain.on(IPC.appLocalBuild, (e) => {
    e.returnValue = localBuild();
  });

  ipcMain.on(IPC.configSet, (_e, patch: Partial<RendererConfig>) => {
    // The clips folder only ever changes through the native folder picker.
    const safe: Partial<RendererConfig> = {};
    if (patch.route) safe.route = patch.route;
    if (Array.isArray(patch.tracks)) safe.tracks = patch.tracks;
    if (Array.isArray(patch.monoChoice)) safe.monoChoice = patch.monoChoice;
    if (Array.isArray(patch.effectsChoice)) safe.effectsChoice = patch.effectsChoice;
    if (isRecord(patch.gameTracks)) safe.gameTracks = patch.gameTracks;
    if (isRecord(patch.gameMonoChoice)) safe.gameMonoChoice = patch.gameMonoChoice;
    if (isRecord(patch.gameEffectsChoice)) safe.gameEffectsChoice = patch.gameEffectsChoice;
    updateConfig(safe);
  });

  ipcMain.handle(IPC.clipsDirChoose, async () => {
    if (!win) return null;
    const r = await dialog.showOpenDialog(win, {
      title: "Choose your clips folder",
      defaultPath: getConfig().clipsDir ?? app.getPath("videos"),
      properties: ["openDirectory"],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    updateConfig({ clipsDir: r.filePaths[0], route: { name: "games" } });
    warmScan = null;
    return r.filePaths[0];
  });

  ipcMain.handle(IPC.libraryScan, () => {
    const p = warmScan ?? scan();
    warmScan = null;
    return p;
  });

  const requireClip = (file: unknown): string => {
    if (!isClipPath(file)) throw new Error("That file is outside the clips folder");
    return file;
  };

  ipcMain.handle(IPC.thumbGet, (_e, file: unknown) => ensureThumb(requireClip(file)));

  ipcMain.handle(IPC.clipProbe, async (_e, file: unknown): Promise<ProbeResult> => {
    try {
      const recording = requireClip(file);
      const [info, remembered] = await Promise.all([probeOnce(recording), getRemembered(recording)]);
      return { ok: true, info: { ...info, ...remembered } };
    } catch (e) {
      return { ok: false, error: errorMessage(e) };
    }
  });

  ipcMain.handle(IPC.trimSet, async (_e, file: unknown, trim: { start: unknown; end: unknown } | null) => {
    if (!isClipPath(file)) return;
    await setTrim(file, trim && typeof trim === "object" ? { start: Number(trim.start), end: Number(trim.end) } : null);
  });

  ipcMain.handle(IPC.mixSet, async (_e, file: unknown, tracks: unknown) => {
    if (!isClipPath(file) || !Array.isArray(tracks)) return;
    // `Array.from` fills a hole, which then fails the check for a level.
    const mix = Array.from(tracks, (track: unknown) => (isRecord(track) ? track : {}));
    await setMix(
      file,
      mix.map((track) => Number(track.db)),
      mix.map((track) => track.mono === true),
      // Effects that do not fit are none at all.
      mix.map((track) => effectsSchema.catch({}).parse(track.effects)),
    );
  });

  ipcMain.handle(IPC.encoderGet, () => bestEncoder());

  ipcMain.handle(IPC.exportStart, async (e, req: ExportRequest) => {
    requireClip(req.path);
    updateHappened({ what: "export started" });
    try {
      return await exportClip(req, (p) => {
        if (!e.sender.isDestroyed()) e.sender.send(IPC.exportProgress, p);
        showTaskbarProgress(p.fraction);
      });
    } finally {
      showTaskbarProgress(null);
      updateHappened({ what: "export over" });
    }
  });

  ipcMain.on(IPC.exportCancel, () => cancelExport());

  ipcMain.on(IPC.clipShow, (_e, file: unknown) => {
    if (isClipPath(file)) shell.showItemInFolder(file);
  });

  ipcMain.on(IPC.clipDrag, (e, file: unknown) => {
    // A drag that cannot be handed over is one that never starts.
    if (isClipPath(file)) void dragOut(e.sender, file).catch(() => {});
  });

  ipcMain.handle(IPC.updateGet, () => updateStatus());

  ipcMain.on(IPC.updateCheck, () => updateHappened({ what: "check asked" }));

  ipcMain.on(IPC.updateRestart, () => updateHappened({ what: "restart asked" }));

  ipcMain.on(IPC.linkOpen, (_e, link: unknown) => {
    if (typeof link === "string" && Object.hasOwn(LINKS, link)) void shell.openExternal(LINKS[link as AppLink]);
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  loadConfig();
  warmScan = scan();

  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    installProtocol();
    registerIpc();
    createWindow();
    // Find the GPU encoder while the user is still browsing, not when they hit export.
    setTimeout(() => void detectEncoders(), 2500);
    startUpdates((status) => {
      if (win && !win.isDestroyed()) win.webContents.send(IPC.updateStatus, status);
    });
  });

  app.on("before-quit", () => {
    cancelExport();
    flushConfig();
    flushTrims();
    flushOrigins();
    flushThumbs();
  });
  app.on("window-all-closed", () => app.quit());
}
