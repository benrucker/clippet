import { contextBridge, ipcRenderer } from 'electron';
import type { Clip, RenameResult } from '../shared/types';

const api = {
  getClipsFolder: (): Promise<string | null> =>
    ipcRenderer.invoke('config:get-clips-folder'),
  selectClipsFolder: (): Promise<string | null> =>
    ipcRenderer.invoke('config:select-clips-folder'),
  listClips: (): Promise<Clip[]> => ipcRenderer.invoke('clips:list'),
  getThumbnail: (filePath: string): Promise<string | null> =>
    ipcRenderer.invoke('clips:thumbnail', filePath),
  renameClip: (filePath: string, newTitle: string): Promise<RenameResult> =>
    ipcRenderer.invoke('clips:rename', filePath, newTitle),
};

contextBridge.exposeInMainWorld('clap', api);

export type ClapApi = typeof api;
