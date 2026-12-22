import { useCallback, useEffect, useLayoutEffect, useRef } from "react";

export interface SettledWrite {
  /** Write shortly. A burst of changes, as in a drag, settles into one write. */
  schedule: () => void;
  /** Write a scheduled change now. Does nothing when none is waiting. */
  flush: () => void;
}

/**
 * Saves something that changes in bursts. `write` runs once the changes have
 * stopped for a moment, and when the component leaves the page, so a change
 * that is still waiting is not lost.
 */
export function useSettledWrite(write: () => void): SettledWrite {
  const latest = useRef(write);
  useLayoutEffect(() => {
    latest.current = write;
  }, [write]);
  const timer = useRef<number | null>(null);

  const flush = useCallback(() => {
    if (timer.current === null) return;
    clearTimeout(timer.current);
    timer.current = null;
    latest.current();
  }, []);

  const schedule = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 400);
  }, [flush]);

  useEffect(() => flush, [flush]);

  return { schedule, flush };
}
