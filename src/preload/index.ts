import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { IPC } from "@shared/ipc";
import type { ClippetApi, Config, ExportProgress, UpdateStatus } from "@shared/types";

const api: ClippetApi = {
  // Read synchronously so the very first render already knows where to go.
  initialConfig: ipcRenderer.sendSync(IPC.configGet) as Config,
  version: ipcRenderer.sendSync(IPC.appVersion) as string,
  localBuild: ipcRenderer.sendSync(IPC.appLocalBuild) as boolean,
  // Reported in kilobytes.
  memoryBytes: process.getSystemMemoryInfo().total * 1024,
  freeMemoryBytes: () => process.getSystemMemoryInfo().free * 1024,
  setConfig: (patch) => ipcRenderer.send(IPC.configSet, patch),
  chooseClipsDir: () => ipcRenderer.invoke(IPC.clipsDirChoose),
  scan: () => ipcRenderer.invoke(IPC.libraryScan),
  thumb: (file) => ipcRenderer.invoke(IPC.thumbGet, file),
  probe: (file) => ipcRenderer.invoke(IPC.clipProbe, file),
  setTrim: (file, trim) => ipcRenderer.invoke(IPC.trimSet, file, trim),
  setMix: (file, tracks) => ipcRenderer.invoke(IPC.mixSet, file, tracks),
  encoder: () => ipcRenderer.invoke(IPC.encoderGet),
  exportClip: (req) => ipcRenderer.invoke(IPC.exportStart, req),
  cancelExport: () => ipcRenderer.send(IPC.exportCancel),
  onExportProgress: (cb) => {
    const listener = (_e: IpcRendererEvent, p: ExportProgress): void => cb(p);
    ipcRenderer.on(IPC.exportProgress, listener);
    return () => ipcRenderer.removeListener(IPC.exportProgress, listener);
  },
  showInFolder: (file) => ipcRenderer.send(IPC.clipShow, file),
  dragOut: (file) => ipcRenderer.send(IPC.clipDrag, file),
  updateStatus: () => ipcRenderer.invoke(IPC.updateGet),
  onUpdateStatus: (cb) => {
    const listener = (_e: IpcRendererEvent, status: UpdateStatus): void => cb(status);
    ipcRenderer.on(IPC.updateStatus, listener);
    return () => ipcRenderer.removeListener(IPC.updateStatus, listener);
  },
  checkForUpdates: () => ipcRenderer.send(IPC.updateCheck),
  restartToUpdate: () => ipcRenderer.send(IPC.updateRestart),
  openLink: (link) => ipcRenderer.send(IPC.linkOpen, link),
};

contextBridge.exposeInMainWorld("clippet", api);
