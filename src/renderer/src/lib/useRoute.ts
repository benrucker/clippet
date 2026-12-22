import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Library, Route } from "@shared/types";
import { api } from "./api";
import { withTransition, type NavKind } from "./nav";
import { fallbackFor, initial, reduce, type Effect, type Event, type Outcome, type State } from "./routeState";

/**
 * Keeps which page the app is on. routeState.ts decides what every event does. This only does
 * what it decides. `show` puts what is known now on the page, as a page turn when it is given a kind.
 */
function openRoutes(
  start: Outcome,
  show: (now: () => State, kind: NavKind | null) => void,
): { dispatch: (event: Event) => void; begin: () => void } {
  /** The one thing here that changes, and only `dispatch` changes it. */
  let state = start.state;
  const now = (): State => state;

  function dispatch(event: Event): void {
    const outcome = reduce(state, event);
    if (outcome.state === state && outcome.effects.length === 0) return;
    state = outcome.state;
    outcome.effects.forEach(perform);
    // A page turn shows it by itself.
    if (!outcome.effects.some((effect) => effect.type === "turn")) show(now, null);
  }

  function perform(effect: Effect): void {
    switch (effect.type) {
      case "read": {
        // Pointing at a recording has read it already (see readAhead.ts), so this is a round trip
        // to the main process and not a wait for ffprobe.
        const { recording } = effect;
        void api.probe(recording).then((read) => dispatch({ type: "read", recording, read }));
        return;
      }
      case "save":
        api.setConfig({ route: effect.route });
        return;
      case "turn":
        show(now, effect.kind);
    }
  }

  return { dispatch, begin: () => start.effects.forEach(perform) };
}

interface RouteNavigation extends Pick<State, "route" | "opened" | "lastGame" | "lastOpened" | "restored"> {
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
  const [start] = useState(() => initial(api.initialConfig.route));
  /** What the page shows. It follows what `dispatch` keeps, a moment later when the page turns to it. */
  const [shown, setShown] = useState(start.state);
  const [{ dispatch, begin }] = useState(() =>
    openRoutes(start, (now, kind) => {
      // Read as it is shown, and not before: by the time a page turns, more may have happened.
      if (kind) withTransition(kind, () => setShown(now()));
      else setShown(now());
    }),
  );
  const { route } = shown;
  useEffect(begin, [begin]);

  const latest = useRef({ lib, scanned });
  useLayoutEffect(() => {
    latest.current = { lib, scanned };
  }, [lib, scanned]);

  const go = useCallback((next: Route, kind?: NavKind) => dispatch({ type: "go", route: next, kind }), [dispatch]);
  const resetToGames = useCallback(() => dispatch({ type: "reset" }), [dispatch]);

  useEffect(() => {
    // Buttons 3 and 4 are the back and forward thumb buttons.
    const onMouseUp = (e: MouseEvent): void => {
      if (e.button !== 3 && e.button !== 4) return;
      e.preventDefault();
      dispatch({ type: "step", by: e.button === 3 ? -1 : 1, ...latest.current });
    };
    window.addEventListener("mouseup", onMouseUp);
    return () => window.removeEventListener("mouseup", onMouseUp);
  }, [dispatch]);

  // A restored route can point at something that has since been moved or deleted.
  useEffect(() => {
    if (!scanned) return;
    const fallback = fallbackFor(route, lib);
    if (fallback) go(fallback, "fade");
  }, [scanned, lib, route, go]);

  const { opened, lastGame, lastOpened, restored } = shown;
  return { route, opened, lastGame, lastOpened, restored, go, resetToGames };
}
