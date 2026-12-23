import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { IPC } from "@shared/ipc";
import type { ClippetApi, Config, ExportProgress } from "@shared/types";

const api: ClippetApi = {
  // Read synchronously so the very first render already knows where to go.
  initialConfig: ipcRenderer.sendSync(IPC.configGet) as Config,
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
  readyUpdate: () => ipcRenderer.invoke(IPC.updateGet),
  onUpdateReady: (cb) => {
    const listener = (_e: IpcRendererEvent, version: string): void => cb(version);
    ipcRenderer.on(IPC.updateReady, listener);
    return () => ipcRenderer.removeListener(IPC.updateReady, listener);
  },
  restartToUpdate: () => ipcRenderer.send(IPC.updateRestart),
};

contextBridge.exposeInMainWorld("clippet", api);
