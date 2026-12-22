import type { Config } from "@shared/types";
import { configFormat } from "./configFormat";
import { jsonWriter, userFile } from "./jsonFile";
import { isInside } from "./library";
import { loadVersioned, serialize } from "./versioned";

const FILE = "config.json";

let config: Config = configFormat.fallback();
const writer = jsonWriter(FILE, () => serialize(configFormat, config));

/** Synchronous on purpose: it is one tiny file and the first paint depends on it. */
export function loadConfig(): Config {
  config = loadVersioned(userFile(FILE), configFormat);
  return config;
}

export function getConfig(): Config {
  return config;
}

/** True for a path inside the clips folder. Every path the renderer hands over is checked with this. */
export function isClipPath(file: unknown): file is string {
  return typeof file === "string" && isInside(config.clipsDir, file);
}

export function updateConfig(patch: Partial<Config>): void {
  config = { ...config, ...patch };
  writer.schedule();
}

export const flushConfig = writer.flush;
