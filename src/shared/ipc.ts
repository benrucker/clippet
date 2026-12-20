/** IPC channel names, shared by the preload bridge and the main process. */
export const IPC = {
  configGet: 'config:get',
  configSet: 'config:set',
  clipsDirChoose: 'clips-dir:choose',
  libraryScan: 'library:scan',
  thumbGet: 'thumb:get',
  // Electron quotes the channel in the error the editor shows when a clip cannot be read.
  clipProbe: 'probe',
  clipShow: 'clip:show',
  trimSet: 'trim:set',
  encoderGet: 'encoder:get',
  exportStart: 'export:start',
  exportCancel: 'export:cancel',
  exportProgress: 'export:progress',
} as const;
