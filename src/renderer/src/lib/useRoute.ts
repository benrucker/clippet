import { useCallback, useEffect, useLayoutEffect, useReducer, useRef } from "react";
import type { Library, ProbeResult, Route } from "@shared/types";
import { api } from "./api";
import { withTransition, type NavKind } from "./nav";

const DEPTH: Record<Route["name"], number> = { games: 0, game: 1, editor: 2, clip: 2 };

interface RouteState {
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
}

const arriveAt = (
  from: Pick<RouteState, "lastGame" | "lastOpened">,
  route: Route,
  opened: ProbeResult | null,
): RouteState => ({
  route,
  opened,
  lastGame: route.name !== "games" ? route.game : from.lastGame,
  lastOpened: route.name === "editor" ? route.recording : route.name === "clip" ? route.clip : from.lastOpened,
  restored: false,
});

/** A page was opened, or the recording of the editor the app reopened on has been read. */
type RouteEvent = { arrived: Route; opened: ProbeResult | null } | { read: ProbeResult; recording: string };

function routeReducer(state: RouteState, event: RouteEvent): RouteState {
  if ("arrived" in event) return arriveAt(state, event.arrived, event.opened);
  const { route } = state;
  const awaited = route.name === "editor" && route.recording === event.recording && !state.opened;
  return awaited ? { ...state, opened: event.read } : state;
}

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

/** The pages visited, as a browser keeps them. `index` is the one being shown. */
interface History {
  entries: Route[];
  index: number;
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

interface RouteNavigation extends RouteState {
  /** Open a page. The animation follows the direction through the pages unless one is given. */
  go: (next: Route, kind?: NavKind) => void;
  /** Start again at the games page with nothing to go back to. It does not animate. */
  resetToGames: () => void;
}

/**
 * The page the app is on, and the ways to change it: opening a page, and the
 * mouse's back and forward buttons. Until the library is `scanned`, no page
 * counts as gone.
 */
export function useRoute(lib: Library | null, scanned: boolean): RouteNavigation {
  const [state, dispatch] = useReducer(routeReducer, api.initialConfig.route, (initial) => ({
    ...arriveAt({ lastGame: null, lastOpened: null }, initial, null),
    restored: true,
  }));
  const { route, opened } = state;
  const history = useRef(historyEndingAt(api.initialConfig.route));
  const latest = useRef({ route, lib, scanned });
  useLayoutEffect(() => {
    latest.current = { route, lib, scanned };
  }, [route, lib, scanned]);

  /** Counts the pages asked for, so that only the last one asked for is turned to. */
  const asked = useRef(0);

  /**
   * Turns to a page, and calls `visit` as it does. The editor's recording is read first, so that
   * the editor is whole when the page turns to it. Pointing at a recording has read it already
   * (see readAhead.ts), so this is a round trip to the main process and not a wait for ffprobe.
   */
  const transitionTo = useCallback((next: Route, kind: NavKind | undefined, visit: () => void) => {
    const mine = ++asked.current;
    const arrive = (read: ProbeResult | null): void => {
      if (mine !== asked.current) return;
      visit();
      const from = latest.current.route;
      const direction = DEPTH[next.name] >= DEPTH[from.name] ? "forward" : "back";
      api.setConfig({ route: next });
      withTransition(kind ?? direction, () => dispatch({ arrived: next, opened: read }));
    };
    if (next.name === "editor") void api.probe(next.recording).then(arrive);
    else arrive(null);
  }, []);

  const go = useCallback(
    (next: Route, kind?: NavKind) => {
      transitionTo(next, kind, () => {
        history.current.entries.splice(++history.current.index, Infinity, next);
      });
    },
    [transitionTo],
  );

  const resetToGames = useCallback(() => {
    // A page still waiting for its recording to be read is not turned to after this.
    asked.current++;
    history.current = historyEndingAt({ name: "games" });
    dispatch({ arrived: { name: "games" }, opened: null });
  }, []);

  // The app reopened on the editor, which no page turn has read the recording for.
  useEffect(() => {
    if (route.name !== "editor" || opened) return;
    const { recording } = route;
    let live = true;
    void api.probe(recording).then((read) => {
      if (live) dispatch({ read, recording });
    });
    return () => {
      live = false;
    };
  }, [route, opened]);

  /** Step back or forward through the visited pages, past any that are gone or would change nothing. */
  const stepThroughHistory = useCallback(
    (step: -1 | 1) => {
      const now = latest.current;
      const { entries } = history.current;
      for (let index = history.current.index + step; index >= 0 && index < entries.length; index += step) {
        const entry = entries[index]!;
        if (sameRoute(entry, now.route) || (now.scanned && !routeExists(entry, now.lib))) continue;
        transitionTo(entry, undefined, () => {
          history.current.index = index;
        });
        return;
      }
    },
    [transitionTo],
  );

  useEffect(() => {
    // Buttons 3 and 4 are the back and forward thumb buttons.
    const onMouseUp = (e: MouseEvent): void => {
      if (e.button !== 3 && e.button !== 4) return;
      e.preventDefault();
      stepThroughHistory(e.button === 3 ? -1 : 1);
    };
    window.addEventListener("mouseup", onMouseUp);
    return () => window.removeEventListener("mouseup", onMouseUp);
  }, [stepThroughHistory]);

  // A restored route can point at something that has since been moved or deleted.
  useEffect(() => {
    if (!scanned) return;
    // Fall back to the page above the first one that is gone.
    const pages = pathTo(route);
    const fallback = pages[pages.findIndex((r) => !routeExists(r, lib)) - 1];
    if (fallback) go(fallback, "fade");
  }, [scanned, lib, route, go]);

  return { ...state, go, resetToGames };
}
