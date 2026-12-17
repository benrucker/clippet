import { flushSync } from 'react-dom';
import { tearKeyframes } from './torn';

export type NavKind = 'forward' | 'back' | 'fade';

export function installTransitions(): void {
  const style = document.createElement('style');
  style.textContent = tearKeyframes();
  document.head.appendChild(style);
}

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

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

/** Scroll offsets per view, so going back lands where you left. */
export const scrollMemory = new Map<string, number>();
