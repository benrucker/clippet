import { useLayoutEffect, useRef, type RefObject } from "react";
import { flushSync } from "react-dom";
import type { NavKind } from "./routeState";
import { tearKeyframes } from "./torn";

export type { NavKind };

export function installTransitions(): void {
  const style = document.createElement("style");
  style.textContent = tearKeyframes();
  document.head.appendChild(style);
}

const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

/**
 * How long the browser gets to snapshot the old page before the animation is
 * given up. It normally takes a frame or two. A window resized at that moment
 * leaves the browser waiting four seconds for a snapshot that never arrives,
 * with the page change held up behind it.
 */
const SNAPSHOT_MS = 300;

/** Run a state update as a page change: a paper tear sweeps the old view away. */
export function withTransition(kind: NavKind, update: () => void): void {
  if (reduced.matches) {
    update();
    return;
  }
  const root = document.documentElement;
  root.dataset.nav = kind;
  const vt = document.startViewTransition(() => {
    clearTimeout(overdue);
    flushSync(update);
  });
  const overdue = setTimeout(() => vt.skipTransition(), SNAPSHOT_MS);
  // The browser drops the animation, and rejects this, when the window is hidden
  // or resized or another page change starts first. The update runs all the same.
  vt.ready.catch(() => {});
  void vt.finished.finally(() => {
    if (root.dataset.nav === kind) delete root.dataset.nav;
  });
}

const scrollMemory = new Map<string, number>();

/** A ref for a scrolling view that reopens at the offset it was left at. */
export function useScrollMemory<T extends HTMLElement>(key: string): RefObject<T | null> {
  const scroller = useRef<T>(null);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTop = scrollMemory.get(key) ?? 0;
    return () => {
      scrollMemory.set(key, el.scrollTop);
    };
  }, [key]);
  return scroller;
}
