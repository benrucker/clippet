import { useCallback, useEffect, useLayoutEffect, useReducer, useRef } from "react";
import type { Library, Route } from "@shared/types";
import { api } from "./api";
import { withTransition, type NavKind } from "./nav";

const DEPTH: Record<Route["name"], number> = { games: 0, clips: 1, editor: 2 };

interface RouteState {
  route: Route;
  // Where the user just was, so the page they return to can land its card under the picture.
  lastGame: string | null;
  lastClip: string | null;
}

const routeReducer = (from: Pick<RouteState, "lastGame" | "lastClip">, route: Route): RouteState => ({
  route,
  lastGame: route.name !== "games" ? route.game : from.lastGame,
  lastClip: route.name === "editor" ? route.clip : from.lastClip,
});

function sameRoute(a: Route, b: Route): boolean {
  if (a.name === "games" || b.name === "games") return a.name === b.name;
  if (a.game !== b.game) return false;
  return a.name === "editor" && b.name === "editor" ? a.clip === b.clip : a.name === b.name;
}

/** The pages above a route, from the games page down to the route itself. */
function pathTo(route: Route): Route[] {
  if (route.name === "games") return [route];
  const clips: Route = { name: "clips", game: route.game };
  return route.name === "clips" ? [{ name: "games" }, route] : [{ name: "games" }, clips, route];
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
  return route.name === "clips" || game.clips.some((c) => c.path === route.clip);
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
 * counts as gone. `rendering` is the clip being exported, if one is. Its file
 * is about to be replaced, so the mouse buttons pass over its editor.
 */
export function useRoute(lib: Library | null, scanned: boolean, rendering: string | null): RouteNavigation {
  const [state, setRoute] = useReducer(routeReducer, api.initialConfig.route, (initial) =>
    routeReducer({ lastGame: null, lastClip: null }, initial),
  );
  const { route } = state;
  const history = useRef(historyEndingAt(api.initialConfig.route));
  const latest = useRef({ route, lib, scanned, rendering });
  useLayoutEffect(() => {
    latest.current = { route, lib, scanned, rendering };
  }, [route, lib, scanned, rendering]);

  const transitionTo = useCallback((next: Route, kind?: NavKind) => {
    const from = latest.current.route;
    const direction = DEPTH[next.name] >= DEPTH[from.name] ? "forward" : "back";
    api.setConfig({ route: next });
    withTransition(kind ?? direction, () => setRoute(next));
  }, []);

  const go = useCallback(
    (next: Route, kind?: NavKind) => {
      const { entries } = history.current;
      entries.splice(++history.current.index, Infinity, next);
      transitionTo(next, kind);
    },
    [transitionTo],
  );

  const resetToGames = useCallback(() => {
    history.current = historyEndingAt({ name: "games" });
    setRoute({ name: "games" });
  }, []);

  /** Step back or forward through the visited pages, past any that are gone, closed or would change nothing. */
  const stepThroughHistory = useCallback(
    (step: -1 | 1) => {
      const now = latest.current;
      const { entries } = history.current;
      for (let index = history.current.index + step; index >= 0 && index < entries.length; index += step) {
        const entry = entries[index]!;
        if (sameRoute(entry, now.route) || (now.scanned && !routeExists(entry, now.lib))) continue;
        if (entry.name === "editor" && entry.clip === now.rendering) continue;
        history.current.index = index;
        transitionTo(entry);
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
