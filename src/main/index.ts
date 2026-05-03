import { app, BrowserWindow, ipcMain, dialog, protocol, net } from 'electron';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { getConfig, setConfig } from './config';
import { listClips, renameClip } from './clips';
import { getThumbnail } from './thumbnails';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'clap-file',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      bypassCSP: true,
    },
  },
]);

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    backgroundColor: '#1a1a1a',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: true,
    },
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL);
    win.webContents.openDevTools({ mode: 'detach' });
  } else {
    win.loadFile(path.join(__dirname, '../renderer/index.html'));
  }
}

app.whenReady().then(() => {
  protocol.handle('clap-file', (request) => {
    const url = new URL(request.url);
    let filePath = decodeURIComponent(url.pathname);
    if (process.platform === 'win32' && /^\/[A-Za-z]:/.test(filePath)) {
      filePath = filePath.slice(1);
    }
    return net.fetch(pathToFileURL(filePath).toString());
  });

  ipcMain.handle('config:get-clips-folder', async () => {
    const config = await getConfig();
    return config.clipsFolder ?? null;
  });

  ipcMain.handle('config:select-clips-folder', async () => {
    const result = await dialog.showOpenDialog({
      title: 'Select your clips folder',
      properties: ['openDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const folder = result.filePaths[0];
    await setConfig({ clipsFolder: folder });
    return folder;
  });

  ipcMain.handle('clips:list', async () => {
    const config = await getConfig();
    if (!config.clipsFolder) return [];
    return listClips(config.clipsFolder);
  });

  ipcMain.handle('clips:thumbnail', async (_e, filePath: string) =>
    getThumbnail(filePath),
  );

  ipcMain.handle('clips:rename', async (_e, filePath: string, newTitle: string) =>
    renameClip(filePath, newTitle),
  );

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
