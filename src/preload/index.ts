import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { ClippetApi, Config, ExportProgress } from '@shared/types';

const api: ClippetApi = {
  // Read synchronously so the very first render already knows where to go.
  initialConfig: ipcRenderer.sendSync('config:get') as Config,
  setConfig: (patch) => ipcRenderer.send('config:set', patch),
  chooseClipsDir: () => ipcRenderer.invoke('dir:choose'),
  scan: () => ipcRenderer.invoke('library:scan'),
  thumb: (file) => ipcRenderer.invoke('thumb', file),
  probe: (file) => ipcRenderer.invoke('probe', file),
  setTrim: (file, trim) => ipcRenderer.send('trim:set', file, trim),
  encoder: () => ipcRenderer.invoke('encoder'),
  exportClip: (req) => ipcRenderer.invoke('export:start', req),
  cancelExport: () => ipcRenderer.send('export:cancel'),
  onExportProgress: (cb) => {
    const listener = (_e: IpcRendererEvent, p: ExportProgress): void => cb(p);
    ipcRenderer.on('export:progress', listener);
    return () => ipcRenderer.removeListener('export:progress', listener);
  },
  showInFolder: (file) => ipcRenderer.send('show-in-folder', file),
};

contextBridge.exposeInMainWorld('clippet', api);
