import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Clip, ThumbResult } from '@shared/types';
import { api } from './api';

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
      .catch((): ThumbResult => ({ url: null, duration: 0, mic: 'none' }))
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
  { rootMargin: '500px 0px' },
);

export function useThumb<T extends Element>(clip: Clip | undefined): [RefObject<T | null>, ThumbResult | undefined] {
  const ref = useRef<T>(null);
  const key = clip ? keyOf(clip) : '';
  const [state, setState] = useState<{ key: string; thumb: ThumbResult | undefined }>(() => ({
    key,
    thumb: cache.get(key),
  }));

  useEffect(() => {
    if (!clip) return;
    const cached = cache.get(key);
    if (cached) {
      setState({ key, thumb: cached });
      return;
    }
    const el = ref.current;
    if (!el) return;
    let live = true;
    watchers.set(el, () => {
      void load(clip).then((thumb) => {
        if (live) setState({ key, thumb });
      });
    });
    observer.observe(el);
    return () => {
      live = false;
      watchers.delete(el);
      observer.unobserve(el);
    };
    // `key` captures everything about the clip that matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return [ref, state.key === key ? state.thumb : cache.get(key)];
}

/** The same record, fetched straight away rather than when a card scrolls into view. */
export function useClipCheck(clip: Clip | undefined): ThumbResult | undefined {
  const key = clip ? keyOf(clip) : '';
  const [state, setState] = useState<{ key: string; thumb: ThumbResult | undefined }>(() => ({
    key,
    thumb: cache.get(key),
  }));

  useEffect(() => {
    if (!clip || cache.has(key)) return;
    let live = true;
    void load(clip).then((thumb) => {
      if (live) setState({ key, thumb });
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return state.key === key && state.thumb ? state.thumb : cache.get(key);
}
