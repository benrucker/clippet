import { configSchema } from "@shared/configSchema";
import type { Config } from "@shared/types";
import type { Format } from "./versioned";

// The format of config.json, and the step from each version it has had to the
// next. docs/saved-data.md has the rules for changing it.

const DEFAULTS: Config = { clipsDir: null, route: { name: "games" }, tracks: [] };

function routeFromV2(route: unknown): unknown {
  if (typeof route !== "object" || route === null) return route;
  const { name, game, clip } = route as Record<string, unknown>;
  if (name === "clips") return { name: "game", game };
  if (name === "editor") return { name: "editor", game, recording: clip };
  return route;
}

export const configFormat: Format<Config> = {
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
