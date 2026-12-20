import { useEffect, useRef, useState, type RefObject } from "react";
import { NO_THUMB, type Clip, type ThumbResult } from "@shared/types";
import { api } from "./api";

// Thumbnails are requested only once a card nears the viewport, then remembered
// for the session so returning to a grid paints instantly.

const cache = new Map<string, ThumbResult>();
const inflight = new Map<string, Promise<ThumbResult>>();
/** Latest known thumbnail per path, whatever its version: used as a video poster. */
const byPath = new Map<string, string>();

const keyOf = (c: Clip): string => `${c.path}|${c.mtimeMs}|${c.size}`;

export const posterFor = (path: string): string | undefined => byPath.get(path);

function load(clip: Clip): Promise<ThumbResult> {
  const key = keyOf(clip);
  let p = inflight.get(key);
  if (!p) {
    p = api
      .thumb(clip.path)
      .catch((): ThumbResult => NO_THUMB)
      .then((r) => {
        cache.set(key, r);
        if (r.url) byPath.set(clip.path, r.url);
        inflight.delete(key);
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
  const [state, setState] = useState<{ key: string; thumb: ThumbResult | undefined }>(() => ({
    key,
    thumb: cache.get(key),
  }));

  const thumb = state.key === key && state.thumb ? state.thumb : cache.get(key);

  useEffect(() => {
    if (!clip) return;
    const cached = cache.get(key);
    if (cached) {
      // It arrived between the render above and this effect: nothing else would show it.
      if (cached !== thumb) setState({ key, thumb: cached });
      return;
    }
    let live = true;
    const request = (): void => {
      void load(clip).then((loaded) => {
        if (live) setState({ key, thumb: loaded });
      });
    };
    if (!target) {
      request();
      return () => {
        live = false;
      };
    }
    const el = target.current;
    if (!el) return;
    watchers.set(el, request);
    observer.observe(el);
    return () => {
      live = false;
      watchers.delete(el);
      observer.unobserve(el);
    };
    // `key` captures everything about the clip that matters here, and `target` is a ref.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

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
