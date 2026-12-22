import type { Library, ProbeResult, Route } from "@shared/types";

// Which page the app is on, and the pages visited. See useRoute.ts, which shows
// the page and does the reading and saving.
//
// Nothing here changes anything or touches the page: `reduce` takes what is
// known and what happened, and returns what is known now and what to do.

/** How a page turn is animated: a tear that sweeps forward or back, or a fade. */
export type NavKind = "forward" | "back" | "fade";

const DEPTH: Record<Route["name"], number> = { games: 0, game: 1, editor: 2, clip: 2 };

type EditorRoute = Extract<Route, { name: "editor" }>;

/** The pages visited, as a browser keeps them. `index` is the one being shown. */
export interface History {
  entries: readonly Route[];
  index: number;
}

/** How a page takes its place among the pages visited: after the one shown, or as the one at `index`. */
type Visit = { type: "push" } | { type: "step"; index: number };

export interface State {
  route: Route;
  /**
   * What reading the editor's recording gave. A page turns to the editor once this is known, so
   * the editor opens whole. It is null on every other page, and after a relaunch on the editor
   * until the recording has been read.
   */
  opened: ProbeResult | null;
  // Where the user just was, so the page they return to can land its card under the picture.
  lastGame: string | null;
  /** The recording or the clip that was last open, by its path. */
  lastOpened: string | null;
  /** The page is the one the app reopened on, and nothing has been opened since. */
  restored: boolean;
  history: History;
  /**
   * The editor page asked for last, while its recording is being read. Any page asked for after
   * it takes its place, so only the last page asked for is turned to.
   */
  awaited: { route: EditorRoute; kind: NavKind | undefined; visit: Visit } | null;
}

export type Event =
  /** Open a page. The animation follows the direction through the pages unless a kind is given. */
  | { type: "go"; route: Route; kind?: NavKind }
  /** Step back or forward through the pages visited. Until the library is `scanned`, no page counts as gone. */
  | { type: "step"; by: -1 | 1; lib: Library | null; scanned: boolean }
  /** A recording has been read. */
  | { type: "read"; recording: string; read: ProbeResult }
  /** Start again at the games page with nothing to go back to. */
  | { type: "reset" };

export type Effect =
  /** Read the recording, then report `read`. */
  | { type: "read"; recording: string }
  /** Remember the page, for the app to reopen on. */
  | { type: "save"; route: Route }
  /** Show what is known now as a page turn. Without this it is shown as it is, with no animation. */
  | { type: "turn"; kind: NavKind };

export interface Outcome {
  state: State;
  effects: Effect[];
}

const unchanged = (state: State): Outcome => ({ state, effects: [] });

function sameRoute(a: Route, b: Route): boolean {
  if (a.name !== b.name) return false;
  if (a.name === "games" || b.name === "games") return true;
  if (a.game !== b.game) return false;
  if (a.name === "editor" && b.name === "editor") return a.recording === b.recording;
  if (a.name === "clip" && b.name === "clip") return a.clip === b.clip;
  return true;
}

/** The pages above a route, from the games page down to the route itself. */
function pathTo(route: Route): Route[] {
  if (route.name === "games") return [route];
  const game: Route = { name: "game", game: route.game };
  return route.name === "game" ? [{ name: "games" }, route] : [{ name: "games" }, game, route];
}

/** After a relaunch there is nothing visited, so Back walks up the pages above the restored one. */
function historyEndingAt(route: Route): History {
  const entries = pathTo(route);
  return { entries, index: entries.length - 1 };
}

/** Whether a route still points at something in the library. */
function routeExists(route: Route, lib: Library | null): boolean {
  if (route.name === "games") return true;
  const game = lib?.games.find((g) => g.name === route.game);
  if (!game) return false;
  if (route.name === "game") return true;
  return route.name === "editor"
    ? game.recordings.some((r) => r.path === route.recording)
    : game.clips.some((c) => c.path === route.clip);
}

/**
 * Where to go from a page whose recording, clip or game has left the library:
 * the page above the first one that is gone. Undefined when nothing is gone.
 */
export function fallbackFor(route: Route, lib: Library | null): Route | undefined {
  const pages = pathTo(route);
  return pages[pages.findIndex((r) => !routeExists(r, lib)) - 1];
}

/** What the app knows as it opens on `route`, the page it was closed on. */
export function initial(route: Route): Outcome {
  const state: State = {
    route,
    opened: null,
    lastGame: route.name !== "games" ? route.game : null,
    lastOpened: route.name === "editor" ? route.recording : route.name === "clip" ? route.clip : null,
    restored: true,
    history: historyEndingAt(route),
    awaited: null,
  };
  // No page turn has read the recording of an editor the app reopens on.
  return { state, effects: route.name === "editor" ? [{ type: "read", recording: route.recording }] : [] };
}

/** Turns the page to `route`. `opened` is what reading its recording gave, for the editor. */
function arrive(
  state: State,
  route: Route,
  opened: ProbeResult | null,
  kind: NavKind | undefined,
  visit: Visit,
): Outcome {
  const { entries, index } = state.history;
  const history: History =
    visit.type === "push"
      ? { entries: [...entries.slice(0, index + 1), route], index: index + 1 }
      : { entries, index: visit.index };
  const direction = DEPTH[route.name] >= DEPTH[state.route.name] ? "forward" : "back";
  return {
    state: {
      route,
      opened,
      lastGame: route.name !== "games" ? route.game : state.lastGame,
      lastOpened: route.name === "editor" ? route.recording : route.name === "clip" ? route.clip : state.lastOpened,
      restored: false,
      history,
      awaited: null,
    },
    effects: [
      { type: "save", route },
      { type: "turn", kind: kind ?? direction },
    ],
  };
}

/**
 * Turns to a page, at once unless it is the editor. The editor's recording is read first, so that
 * the editor is whole when the page turns to it.
 */
function turnTo(state: State, route: Route, kind: NavKind | undefined, visit: Visit): Outcome {
  if (route.name !== "editor") return arrive(state, route, null, kind, visit);
  return {
    state: { ...state, awaited: { route, kind, visit } },
    effects: [{ type: "read", recording: route.recording }],
  };
}

/** What is known after `event`, and what has to be done about it. */
export function reduce(state: State, event: Event): Outcome {
  switch (event.type) {
    case "go":
      return turnTo(state, event.route, event.kind, { type: "push" });
    case "step": {
      const { entries, index } = state.history;
      // The places of the pages in that direction, nearest first.
      const count = event.by === 1 ? entries.length - 1 - index : index;
      const inOrder = Array.from({ length: count }, (_, n) => index + event.by * (n + 1));
      // Past any page that is gone, and any that would change nothing.
      const target = inOrder.find((i) => {
        const entry = entries[i];
        return entry && !sameRoute(entry, state.route) && !(event.scanned && !routeExists(entry, event.lib));
      });
      const entry = target === undefined ? undefined : entries[target];
      return entry && target !== undefined
        ? turnTo(state, entry, undefined, { type: "step", index: target })
        : unchanged(state);
    }
    case "read": {
      const { awaited, route } = state;
      if (awaited?.route.recording === event.recording) {
        return arrive(state, awaited.route, event.read, awaited.kind, awaited.visit);
      }
      const reopened = route.name === "editor" && route.recording === event.recording && !state.opened;
      return reopened ? { state: { ...state, opened: event.read }, effects: [] } : unchanged(state);
    }
    case "reset": {
      const games: Route = { name: "games" };
      return {
        state: {
          ...state,
          route: games,
          opened: null,
          restored: false,
          history: historyEndingAt(games),
          awaited: null,
        },
        effects: [],
      };
    }
  }
}
