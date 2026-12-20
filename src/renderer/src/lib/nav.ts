import { useLayoutEffect, useRef, type RefObject } from "react";
import { flushSync } from "react-dom";
import { tearKeyframes } from "./torn";

export type NavKind = "forward" | "back" | "fade";

export function installTransitions(): void {
  const style = document.createElement("style");
  style.textContent = tearKeyframes();
  document.head.appendChild(style);
}

const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

/** Run a state update as a page change: a paper tear sweeps the old view away. */
export function withTransition(kind: NavKind, update: () => void): void {
  if (reduced.matches || !document.startViewTransition) {
    update();
    return;
  }
  const root = document.documentElement;
  root.dataset.nav = kind;
  const vt = document.startViewTransition(() => flushSync(update));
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
