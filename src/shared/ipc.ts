/** IPC channel names, shared by the preload bridge and the main process. */
export const IPC = {
  configGet: "config:get",
  configSet: "config:set",
  clipsDirChoose: "clips-dir:choose",
  libraryScan: "library:scan",
  thumbGet: "thumb:get",
  clipProbe: "clip:probe",
  clipShow: "clip:show",
  trimSet: "trim:set",
  mixSet: "mix:set",
  encoderGet: "encoder:get",
  exportStart: "export:start",
  exportCancel: "export:cancel",
  exportProgress: "export:progress",
  updateGet: "update:get",
  updateReady: "update:ready",
  updateRestart: "update:restart",
} as const;
