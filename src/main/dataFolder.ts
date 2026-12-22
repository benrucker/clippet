import path from "node:path";

/**
 * The name of the app's data folder. It is lowercase on purpose and does not
 * follow the product name, so it is one folder on every system, including
 * those where `Clippet` and `clippet` are two.
 */
export const DATA_FOLDER = "clippet";

/**
 * Where the app keeps its own files: the folder `--user-data-dir` named when
 * it was given one, and `clippet` in the system's app data folder otherwise.
 */
export function dataFolder(appData: string, userDataDir: string): string {
  return userDataDir === "" ? path.join(appData, DATA_FOLDER) : path.resolve(userDataDir);
}
