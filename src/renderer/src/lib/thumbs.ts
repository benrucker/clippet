import { useCallback, useEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import { NO_THUMB, type Clip, type ThumbResult } from "@shared/types";
import { api } from "./api";

// Thumbnails are requested only once a card nears the viewport, then remembered
// for the session so returning to a grid paints instantly.

const cache = new Map<string, ThumbResult>();
/** Who to tell when a thumbnail lands in the cache, by cache key. */
const listeners = new Map<string, Set<() => void>>();
const inflight = new Map<string, Promise<ThumbResult>>();
/** Latest known thumbnail per path, whatever its version: used as a video poster. */
const byPath = new Map<string, string>();

const keyOf = (c: Clip): string => `${c.path}|${c.mtimeMs}|${c.size}`;

export const posterFor = (path: string): string | undefined => byPath.get(path);

function subscribe(key: string, onChange: () => void): () => void {
  let set = listeners.get(key);
  if (!set) {
    set = new Set();
    listeners.set(key, set);
  }
  const mine = set;
  mine.add(onChange);
  return () => {
    mine.delete(onChange);
    if (mine.size === 0 && listeners.get(key) === mine) listeners.delete(key);
  };
}

function load(path: string, key: string): Promise<ThumbResult> {
  let p = inflight.get(key);
  if (!p) {
    p = api
      .thumb(path)
      .catch((): ThumbResult => NO_THUMB)
      .then((r) => {
        cache.set(key, r);
        if (r.url) byPath.set(path, r.url);
        inflight.delete(key);
        listeners.get(key)?.forEach((notify) => notify());
        return r;
      });
    inflight.set(key, p);
  }
  return p;
}

const watchers = new WeakMap<Element, () => void>();
const observer = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      watchers.get(e.target)?.();
      watchers.delete(e.target);
      observer.unobserve(e.target);
    }
  },
  { rootMargin: "500px 0px" },
);

/**
 * The thumbnail record for a clip, once known. With `target` the request waits
 * until that element nears the viewport; without one it goes out straight away.
 */
function useThumbResult(clip: Clip | undefined, target: RefObject<Element | null> | null): ThumbResult | undefined {
  const key = clip ? keyOf(clip) : "";
  // The effect below goes by the path and the key, not the clip object: a rescan
  // hands every card a new object for the same file.
  const path = clip?.path;
  // The cache is the one source of truth: the card re-renders when its entry lands.
  const subscribeToKey = useCallback((onChange: () => void) => subscribe(key, onChange), [key]);
  const thumb = useSyncExternalStore(subscribeToKey, () => cache.get(key));

  useEffect(() => {
    if (!path || cache.has(key)) return;
    const request = (): void => {
      void load(path, key);
    };
    if (!target) {
      request();
      return;
    }
    const el = target.current;
    if (!el) return;
    watchers.set(el, request);
    observer.observe(el);
    return () => {
      watchers.delete(el);
      observer.unobserve(el);
    };
  }, [key, path, target]);

  return thumb;
}

/** A clip's thumbnail, requested once the element holding the returned ref nears the viewport. */
export function useThumb<T extends Element>(clip: Clip | undefined): [RefObject<T | null>, ThumbResult | undefined] {
  const ref = useRef<T>(null);
  return [ref, useThumbResult(clip, ref)];
}

/** The same record, fetched straight away rather than when a card scrolls into view. */
export function useClipCheck(clip: Clip | undefined): ThumbResult | undefined {
  return useThumbResult(clip, null);
}
