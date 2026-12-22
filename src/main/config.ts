import { configSchema } from "@shared/configSchema";
import type { Config } from "@shared/types";
import { jsonWriter, userFile } from "./jsonFile";
import { isInside } from "./library";
import { loadVersioned, serialize, type Format } from "./versioned";

const FILE = "config.json";
const DEFAULTS: Config = { clipsDir: null, route: { name: "games" }, tracks: [] };

function routeFromV2(route: unknown): unknown {
  if (typeof route !== "object" || route === null) return route;
  const { name, game, clip } = route as Record<string, unknown>;
  if (name === "clips") return { name: "game", game };
  if (name === "editor") return { name: "editor", game, recording: clip };
  return route;
}

const FORMAT: Format<Config> = {
  version: 3,
  steps: {
    // `clipsFolder` is what the first version of the app called the clips folder.
    1: ({ clipsFolder, ...rest }) => ({ ...rest, clipsDir: rest.clipsDir ?? clipsFolder }),
    // A game's page was the route `clips`, and the editor's recording was its `clip`.
    2: ({ route, ...rest }) => ({ ...rest, route: routeFromV2(route) }),
  },
  schema: configSchema,
  fallback: () => DEFAULTS,
  indent: 2,
};

let config: Config = DEFAULTS;
const writer = jsonWriter(FILE, () => serialize(FORMAT, config));

/** Synchronous on purpose: it is one tiny file and the first paint depends on it. */
export function loadConfig(): Config {
  config = loadVersioned(userFile(FILE), FORMAT);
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
