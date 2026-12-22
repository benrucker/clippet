import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { RecordingInfo, Trim } from "@shared/types";
import { api } from "../../lib/api";
import { isWholeClip, markIn, markOut, restoreTrim } from "../../lib/selection";

export interface Selection {
  trim: Trim;
  /** The selection and the recording's length as of now, for code that runs outside React's render. */
  latest: RefObject<Trim & { duration: number }>;
  /** The user moved the selection. It is remembered for this recording shortly after. */
  change: (next: Trim) => void;
  markIn: (at: number) => void;
  markOut: (at: number) => void;
  /** Write a change that is still waiting to be remembered. */
  flush: () => void;
}

/**
 * The recording's selection. It opens as it was left the last time the
 * recording was open, and every change the user makes is remembered. An export
 * does not clear it.
 */
export function useSelection(recordingPath: string, info: RecordingInfo | null): Selection {
  const duration = info?.duration ?? 0;
  const restored = useMemo(() => restoreTrim(info?.trim, info?.duration ?? 0), [info]);
  const [changed, setChanged] = useState<Trim | null>(null);
  const trim = changed ?? restored;

  const latest = useRef({ ...trim, duration });
  useLayoutEffect(() => {
    latest.current = { ...trim, duration };
  }, [trim, duration]);
  const timer = useRef<number | null>(null);

  const flush = useCallback(() => {
    if (timer.current === null) return;
    clearTimeout(timer.current);
    timer.current = null;
    const { start, end, duration: d } = latest.current;
    if (!(d > 0)) return;
    void api.setTrim(recordingPath, isWholeClip(latest.current, d) ? null : { start, end });
  }, [recordingPath]);

  const change = useCallback(
    (next: Trim) => {
      // Until the recording has been read there is nothing to select, and a mark made
      // that early must not replace the selection that is about to be restored.
      if (!(latest.current.duration > 0)) return;
      // Updated here as well as after render, so a second change in the same frame builds on this one.
      latest.current = { ...next, duration: latest.current.duration };
      setChanged(next);
      // A drag settles into one write.
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, 400);
    },
    [flush],
  );

  // Leaving the editor must not lose a change that is still waiting to be written.
  useEffect(() => flush, [flush]);

  const setIn = useCallback((at: number) => change(markIn(latest.current, at, latest.current.duration)), [change]);
  const setOut = useCallback((at: number) => change(markOut(latest.current, at)), [change]);

  return { trim, latest, change, markIn: setIn, markOut: setOut, flush };
}
