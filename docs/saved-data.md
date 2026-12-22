# Saved data

Clippet keeps its own files in the app's data folder, `%APPDATA%\clippet`. The folder's name is lowercase whatever the app is called, so it is the same folder on a system that tells `Clippet` from `clippet`. Starting the app with `--user-data-dir=<folder>` uses that folder instead.

| File                | Holds                                                                                    |
| ------------------- | ---------------------------------------------------------------------------------------- |
| `config.json`       | The clips folder, the page to reopen, the mix last set in each game and overall, window. |
| `trims.json`        | For each recording, the start and end last selected and the mix last set.                |
| `thumbs/`           | The thumbnail cache.                                                                     |
| `clip-origins.json` | A cache of which recording each clip was cut from, and which part.                       |

Nothing here says which clips exist or where they came from. Each clip's file carries that itself, as [Export](export.md) describes.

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

- Raise `version` in the file's format and add the step from the old version to the new one. `src/main/configFormat.ts` and `src/main/trimsFormat.ts` hold the formats, and `test/versioned.test.ts` loads a file of each version that has shipped. A new version adds one there.
- A step that has shipped never changes. A later change is a new step.
- A new optional setting with a default needs no new version. A rename, a change of meaning or a change of structure does.

## Caches

The caches have no version and are never upgraded. A cache can be deleted at any time, and the app fills it again.

- `thumbs/` holds one image for each recording and clip a page has shown. A file that changes gets a new image. A scan drops the images of files that have left the folder it scanned or have changed since, and keeps those of any other library folder. When its format changes, it moves to a new folder.
- `clip-origins.json` saves reading every clip's tags on every scan. An entry is keyed by the clip's path, modified time and size, so a file that changes is read again. A scan drops the entries for clips that have left the folder it scanned, and keeps those of any other library folder. When its format changes, it moves to a new file name.
