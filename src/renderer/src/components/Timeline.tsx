import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type JSX,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { dbToGain } from "@shared/mix";
import { INK } from "@shared/palette";
import type { TrackSetting, Trim } from "@shared/types";
import { shortTime } from "../lib/format";
import { PEAK_BUCKETS, type Mixer } from "../lib/mixer";
import { MIN_SELECTION } from "../lib/selection";

/** A part of the recording that is already a clip. */
export interface TimelineMark extends Trim {
  id: string;
  /** The clip's name. */
  name: string;
}

export interface TimelineHandle {
  setPlayhead: (t: number) => void;
  redraw: () => void;
}

interface Props {
  duration: number;
  trim: Trim;
  /** Shown above the ruler, each over the part it holds. */
  marks: TimelineMark[];
  /** The user clicked a mark, to select its part again. */
  onMark: (mark: TimelineMark) => void;
  trackNames: string[];
  settings: TrackSetting[];
  mixer: RefObject<Mixer | null>;
  disabled: boolean;
  onScrubStart: () => void;
  onScrub: (t: number) => void;
  onTrim: (trim: Trim, moved: "in" | "out") => void;
  /** The playhead or the handle was let go. */
  onDragEnd: () => void;
}

/** Ruler spacings, in seconds. Whole seconds only, as that is all a label shows. */
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600];
const BAR = 3;
/** The halftone over the trimmed-off ends: how far apart its dots are, in px, and their radius as `.tl-dots` draws them. */
const PITCH = 5;
const DOT = 1.2;
/** The grid lines either side of `from`..`to` that take in every dot it touches, so that none is cut through. */
const wholeDots = (from: number, to: number): [number, number] => [
  Math.floor((from - DOT) / PITCH + 0.5) * PITCH,
  Math.ceil((to + DOT) / PITCH - 0.5) * PITCH,
];

/** The height of a row of marks, in px. `.tl-cut` is a little shorter, which leaves a gap between rows. */
const MARK_ROW = 18;

/** Gives each mark a row: the first one where it overlaps nothing placed before it. */
function stack(marks: TimelineMark[]): { mark: TimelineMark; row: number }[] {
  /** Where the last mark on each row ends. */
  const ends: number[] = [];
  return [...marks]
    .sort((a, b) => a.start - b.start)
    .map((mark) => {
      const free = ends.findIndex((end) => end <= mark.start);
      const row = free === -1 ? ends.length : free;
      ends[row] = mark.end;
      return { mark, row };
    });
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

type Drag = { kind: "scrub" } | { kind: "in" | "out"; offset: number };

export const Timeline = forwardRef<TimelineHandle, Props>(function Timeline(props, ref): JSX.Element {
  const { duration, trim, marks, trackNames, settings, disabled } = props;
  const { start, end } = trim;
  const body = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const playhead = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  /** The box of halftone each track label clears, by lane. */
  const [knockouts, setKnockouts] = useState<(Box | undefined)[]>([]);
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  }, [props]);
  const geometry = useRef({ width: 0, playhead: 0 });
  const drag = useRef<Drag | null>(null);

  // Both read everything through refs, so they keep one identity for the component's life.
  const placePlayhead = useCallback((): void => {
    const g = geometry.current;
    const d = latest.current.duration;
    const x = d > 0 ? (g.playhead / d) * g.width : 0;
    if (playhead.current) playhead.current.style.transform = `translate3d(${x.toFixed(2)}px,0,0)`;
  }, []);

  const draw = useCallback((): void => {
    const c = canvas.current;
    if (!c) return;
    const { settings: trackSettings, mixer, trackNames: names } = latest.current;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const g = c.getContext("2d");
    if (!g || !w) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const lanes = Math.max(1, names.length);
    const laneH = h / lanes;
    g.fillStyle = INK;
    for (let t = 0; t < names.length; t++) {
      const mid = laneH * (t + 0.5);
      const peaks = mixer.current?.peaks[t];
      const s = trackSettings[t];
      const gain = s ? dbToGain(s.db) : 1;
      const mono = s?.mono ?? false;
      const loadedTo = (mixer.current?.loaded[t] ?? 0) * w;
      for (let x = 0; x < w; x += BAR) {
        let hh = 0.5;
        if (peaks && x <= loadedTo) {
          const b0 = Math.floor((x / w) * PEAK_BUCKETS);
          const b1 = Math.max(b0 + 1, Math.floor(((x + BAR) / w) * PEAK_BUCKETS));
          let v = 0;
          for (let b = b0; b < b1 && b < PEAK_BUCKETS; b++) {
            const l = peaks[2 * b] ?? 0;
            const r = peaks[2 * b + 1] ?? 0;
            const a = mono ? (l + r) / 2 : l > r ? l : r;
            if (a > v) v = a;
          }
          // A gentle curve keeps quiet passages visible without flattening loud ones.
          hh = Math.max(0.5, Math.pow(Math.min(1, v * gain), 0.6) * laneH * 0.44);
        }
        g.fillRect(x, mid - hh, BAR - 1, hh * 2);
      }
    }
  }, []);

  useImperativeHandle(ref, () => ({
    setPlayhead(t: number) {
      geometry.current.playhead = t;
      placePlayhead();
    },
    redraw: draw,
  }));

  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      geometry.current.width = el.clientWidth;
      setWidth(el.clientWidth);
      placePlayhead();
      draw();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [draw, placePlayhead]);

  // The canvas shows the tracks at their fader settings and nothing else, so
  // only those repaint it. Waveform data arriving is announced through `redraw`.
  useEffect(draw, [draw, trackNames, settings]);

  // Each label clears the halftone behind it. One observer watches them all.
  // It reports a label when the label appears and whenever its size changes,
  // which is a new name or the font arriving.
  const [labelObserver] = useState(
    () =>
      new ResizeObserver((entries) => {
        const measured = entries.map(({ target }) => {
          const l = target as HTMLElement;
          const [left, right] = wholeDots(l.offsetLeft, l.offsetLeft + l.offsetWidth);
          const [top, bottom] = wholeDots(l.offsetTop, l.offsetTop + l.offsetHeight);
          return { lane: Number(l.dataset.lane), box: { left, top, width: right - left, height: bottom - top } };
        });
        setKnockouts((prev) => {
          const next = [...prev];
          for (const { lane, box } of measured) next[lane] = box;
          return JSON.stringify(next) === JSON.stringify(prev) ? prev : next;
        });
      }),
  );
  const observeLabel = useCallback(
    (label: HTMLElement) => {
      labelObserver.observe(label);
      return () => labelObserver.unobserve(label);
    },
    [labelObserver],
  );

  const timeAt = (clientX: number): number => {
    const rect = body.current!.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    return f * latest.current.duration;
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (disabled || e.button !== 0 || !(duration > 0)) return;
    const handle = (e.target as HTMLElement).closest<HTMLElement>("[data-handle]")?.dataset.handle;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
    if (handle === "in" || handle === "out") {
      const at = handle === "in" ? latest.current.trim.start : latest.current.trim.end;
      drag.current = { kind: handle, offset: timeAt(e.clientX) - at };
    } else {
      drag.current = { kind: "scrub" };
      latest.current.onScrubStart();
      latest.current.onScrub(timeAt(e.clientX));
    }
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const d = drag.current;
    if (!d) return;
    const p = latest.current;
    if (d.kind === "scrub") {
      p.onScrub(timeAt(e.clientX));
    } else if (d.kind === "in") {
      const s = Math.min(Math.max(0, timeAt(e.clientX) - d.offset), p.trim.end - MIN_SELECTION);
      p.onTrim({ start: Math.max(0, s), end: p.trim.end }, "in");
    } else {
      const t = Math.max(Math.min(p.duration, timeAt(e.clientX) - d.offset), p.trim.start + MIN_SELECTION);
      p.onTrim({ start: p.trim.start, end: Math.min(p.duration, t) }, "out");
    }
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (!drag.current) return;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    latest.current.onDragEnd();
  };

  const ticks: number[] = [];
  if (duration > 0 && width > 0) {
    const step = STEPS.find((s) => (s / duration) * width >= 68) ?? 3600;
    for (let t = 0; t <= duration - step * 0.35; t += step) ticks.push(t);
  }
  const pct = (t: number): string => `${duration > 0 ? (Math.min(t, duration) / duration) * 100 : 0}%`;
  const stacked = duration > 0 ? stack(marks) : [];
  const markRows = stacked.reduce((n, s) => Math.max(n, s.row + 1), 0);

  return (
    <div className={`tl${disabled ? " is-disabled" : ""}`}>
      {stacked.length > 0 && (
        <div className="tl-cuts" style={{ height: markRows * MARK_ROW }}>
          {stacked.map(({ mark, row }) => (
            <button
              key={mark.id}
              type="button"
              className="tl-cut"
              style={{
                left: pct(mark.start),
                width: pct(Math.min(mark.end, duration) - mark.start),
                top: row * MARK_ROW,
              }}
              title={`${mark.name}.mp4 holds ${shortTime(mark.start)} to ${shortTime(mark.end)}. Click to select that part again.`}
              onClick={() => props.onMark(mark)}
            >
              {mark.name}
            </button>
          ))}
        </div>
      )}
      <div className="tl-ruler" aria-hidden>
        {ticks.map((t) => (
          <span key={t} style={{ left: pct(t) }}>
            {shortTime(t)}
          </span>
        ))}
      </div>
      <div
        className="tl-body"
        ref={body}
        style={{ height: Math.max(1, trackNames.length) * 46 }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <canvas ref={canvas} />
        <div className="tl-lanes" aria-hidden>
          {trackNames.map((n, i) => (
            <div key={i}>
              <span ref={observeLabel} data-lane={i}>
                {n}
              </span>
            </div>
          ))}
        </div>
        <div className="tl-shade" style={{ left: 0, width: pct(start) }} />
        <div className="tl-shade" style={{ left: pct(end), right: 0 }} />
        <div className="tl-dots" style={{ backgroundSize: `${PITCH}px ${PITCH}px` }}>
          <i style={{ left: pct(start), width: pct(end - start) }} />
          {knockouts.slice(0, trackNames.length).map((k, i) => k && <i key={i} style={k} />)}
        </div>
        <div className="tl-sel" style={{ left: pct(start), width: pct(end - start) }} />
        <div className="tl-handle tl-in" data-handle="in" style={{ left: pct(start) }} title="Drag to set the start">
          <span>In</span>
        </div>
        <div className="tl-handle tl-out" data-handle="out" style={{ left: pct(end) }} title="Drag to set the end">
          <span>Out</span>
        </div>
        <div className="tl-playhead" ref={playhead} />
      </div>
    </div>
  );
});
