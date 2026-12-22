import type { Trim } from "@shared/types";

// The rules of the selection: the part of a clip between the in and out points.

/** Shortest selection the editor will allow, in seconds. */
export const MIN_SELECTION = 0.1;

export const isWholeClip = (trim: Trim, duration: number): boolean =>
  trim.start <= 0.001 && trim.end >= duration - 0.001;

/** The selection a clip opens with: the one saved for it, fitted to its length, or all of it. */
export function restoreTrim(saved: Trim | undefined, duration: number): Trim {
  const end = Math.min(saved?.end ?? duration, duration);
  const start = Math.min(saved?.start ?? 0, Math.max(0, end - MIN_SELECTION));
  return { start, end };
}

/** Start the selection at `at`. If that passes the out point, the selection runs to the end of the clip. */
export function markIn(trim: Trim, at: number, duration: number): Trim {
  const start = Math.min(at, duration - MIN_SELECTION);
  return { start: Math.max(0, start), end: start > trim.end - MIN_SELECTION ? duration : trim.end };
}

/** End the selection at `at`. If that precedes the in point, the selection runs from the start of the clip. */
export function markOut(trim: Trim, at: number): Trim {
  const end = Math.max(at, MIN_SELECTION);
  return { start: end < trim.start + MIN_SELECTION ? 0 : trim.start, end };
}

/** Drag the in point to `at`. It stops at the start of the clip, and short of the out point. */
export function dragIn(trim: Trim, at: number): Trim {
  return { start: Math.max(0, Math.min(at, trim.end - MIN_SELECTION)), end: trim.end };
}

/** Drag the out point to `at`. It stops at the end of the clip, and short of the in point. */
export function dragOut(trim: Trim, at: number, duration: number): Trim {
  return { start: trim.start, end: Math.min(duration, Math.max(at, trim.start + MIN_SELECTION)) };
}
