# Saved data

clippet keeps its own files in the app's data folder, `%APPDATA%\clippet`.

| File          | Holds                                                                     |
| ------------- | ------------------------------------------------------------------------- |
| `config.json` | The clips folder, the page to reopen, fader levels, mono choices, window. |
| `trims.json`  | The start and end of each clip that is trimmed but not exported yet.      |
| `thumbs/`     | The thumbnail cache.                                                      |

## Versions

`config.json` and `trims.json` each carry a `version` number. A file without one is version 1.

- A build reads every version up to its own, and writes only its own.
- An older file is upgraded one version at a time when it loads, then saved in the current format.
- Before an upgrade, the file is copied beside itself as it was: `config.v1.json`.
- After the upgrade the contents are checked. A setting that does not fit falls back to its default by itself, and the others are kept. A key the build does not know is dropped.

## Files a build cannot use

A build never overwrites a file it could not read. It renames the file and starts from defaults.

- A file from a newer build keeps its version in the name: `config.v3.json`.
- A file that is not JSON, has no usable version, or fails its upgrade becomes `config.broken.json`.

## Changing a format

- Raise `version` in the file's format and add the step from the old version to the new one. `src/main/config.ts` and `src/main/trims.ts` hold the formats.
- A step that has shipped never changes. A later change is a new step.
- A new optional setting with a default needs no new version. A rename, a change of meaning or a change of structure does.

## Caches

The thumbnail cache has no version and is never upgraded. When its format changes, it moves to a new folder and the app makes the thumbnails again.
