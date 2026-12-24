import {
  forwardRef,
  useImperativeHandle,
  useRef,
  type CSSProperties,
  type JSX,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { MAX_DB, MIN_DB } from "@shared/mix";
import { DEFAULT_TRACK, hasDehum, type AudioTrackInfo, type TrackSetting } from "@shared/types";
import { ampToPos, dbToPos, FADER_TICKS, formatDb, posToDb } from "../lib/fader";
import type { AudioFallback } from "../lib/mixer";
import { LowCutIcon } from "./Icons";

export interface MixerPanelHandle {
  /** Feed the post-fader peaks since the last call; called once per animation frame. */
  tick: (levels: Float32Array, dt: number) => void;
}

interface Props {
  tracks: AudioTrackInfo[];
  settings: TrackSetting[];
  /** Set when the preview is not playing this clip's audio the usual way. The panel says so. */
  fallback?: AudioFallback;
  onChange: (track: number, patch: Partial<TrackSetting>) => void;
}

/** Where unity sits on the fader's travel, for the stylesheet's unity mark and meter colors. */
const UNITY = { "--unity": `${(dbToPos(0) * 100).toFixed(2)}%` } as CSSProperties;

/**
 * What the panel says about each fallback: a flag for the header with a tooltip,
 * and for one that changes what is heard, a note under the strips.
 */
const FALLBACKS: Record<AudioFallback, { flag: string; tip?: string; title?: string; note?: string }> = {
  streamed: {
    flag: "Streamed",
    tip: "This clip does not fit in free memory, so its audio plays from disk. After a far jump, playback waits a moment for it. The export comes out the same.",
  },
  video: {
    flag: "No mixer",
    title: "Mixer unavailable",
    note: "You are hearing the video’s own audio, which is its first track as recorded. The faders do nothing to it, but they still set the export.",
  },
};

const clampDb = (db: number): number => Math.min(MAX_DB, Math.max(MIN_DB, Math.round(db * 10) / 10));

function Fader({ db, label, onChange }: { db: number; label: string; onChange: (db: number) => void }): JSX.Element {
  const slot = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; pos: number; height: number } | null>(null);
  const pos = dbToPos(db);

  const commit = (p: number): void => {
    if (p <= 0.004) return onChange(MIN_DB);
    const d = clampDb(posToDb(p));
    // A soft detent at unity: the one level people aim for.
    onChange(Math.abs(d) < 0.6 ? 0 : d);
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return;
    const rect = slot.current!.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus();
    let p = pos;
    // Grabbing the cap drags it from where it is; clicking the slot jumps there.
    if (!(e.target as HTMLElement).closest(".fader-cap")) {
      p = Math.min(1, Math.max(0, 1 - (e.clientY - rect.top) / rect.height));
      commit(p);
    }
    drag.current = { y: e.clientY, pos: p, height: rect.height };
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const d = drag.current;
    if (!d) return;
    commit(Math.min(1, Math.max(0, d.pos + (d.y - e.clientY) / d.height)));
  };

  const onPointerUp = (): void => {
    drag.current = null;
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    const step = e.shiftKey ? 0.1 : 0.5;
    let next: number | null = null;
    if (e.key === "ArrowUp") next = db + step;
    else if (e.key === "ArrowDown") next = db - step;
    else if (e.key === "PageUp") next = db + 3;
    else if (e.key === "PageDown") next = db - 3;
    else if (e.key === "Home") next = 0;
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation();
    onChange(clampDb(next));
  };

  return (
    <div
      className="fader"
      role="slider"
      tabIndex={0}
      aria-label={`${label} volume`}
      aria-orientation="vertical"
      aria-valuemin={MIN_DB}
      aria-valuemax={MAX_DB}
      aria-valuenow={db}
      aria-valuetext={`${formatDb(db)} dB`}
      // The one place the exact level is written out.
      title={`${formatDb(db)} dB. Double-click to reset to 0 dB.`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
      onDoubleClick={() => onChange(0)}
      onWheel={(e) => onChange(clampDb(db + (e.deltaY < 0 ? 0.5 : -0.5)))}
    >
      <div className="fader-slot" ref={slot}>
        <div className="fader-cap" style={{ top: `${(1 - pos) * 100}%` }} />
      </div>
    </div>
  );
}

const Scale = (): JSX.Element => (
  <div className="scale" aria-hidden>
    {FADER_TICKS.map((d) => (
      <span key={d} className={d === 0 ? "is-unity" : ""} style={{ top: `${(1 - dbToPos(d)) * 100}%` }}>
        {d > 0 ? `+${d}` : d === 0 ? "0" : `−${-d}`}
      </span>
    ))}
    <span style={{ top: "100%" }}>−∞</span>
  </div>
);

export const MixerPanel = forwardRef<MixerPanelHandle, Props>(function MixerPanel(
  { tracks, settings, fallback, onChange },
  ref,
): JSX.Element {
  const covers = useRef<(HTMLElement | null)[]>([]);
  const shown = useRef<number[]>([]);
  const clipLight = useRef<HTMLButtonElement>(null);
  /** The mix has clipped since the light was last cleared. */
  const clipped = useRef(false);
  const showClipped = (on: boolean): void => {
    clipped.current = on;
    clipLight.current?.classList.toggle("is-lit", on);
  };
  const said = fallback && tracks.length > 0 ? FALLBACKS[fallback] : null;

  useImperativeHandle(ref, () => ({
    tick(levels, dt) {
      const fall = Math.exp(-dt / 0.28);
      for (let i = 0; i < levels.length; i++) {
        const el = covers.current[i];
        if (!el) continue;
        const prev = shown.current[i] ?? 0;
        let next = Math.max(ampToPos(levels[i] ?? 0), prev * fall);
        // The fall never reaches zero by itself; below a hair's width, call it silence.
        if (next < 0.003) next = 0;
        if (next === prev) continue;
        shown.current[i] = next;
        el.style.transform = `scaleY(${(1 - next).toFixed(4)})`;
      }
      // Anything past full scale will clip, in the preview and in the export alike.
      // The light stays on once that has happened, until it is clicked.
      const bus = levels.length - 2;
      if (!clipped.current && Math.max(levels[bus] ?? 0, levels[bus + 1] ?? 0) > 1) showClipped(true);
    },
  }));

  const meter = (i: number): JSX.Element => (
    <div className="meter" aria-hidden>
      {[0, 1].map((ch) => (
        <span key={ch}>
          <i
            ref={(el) => {
              covers.current[i * 2 + ch] = el;
            }}
          />
        </span>
      ))}
    </div>
  );

  return (
    <aside className="mixer" style={UNITY}>
      <header className="mixer-head">
        <h2>Mix</h2>
        <span className="mixer-sub">
          {said && <b title={said.tip}>{said.flag}</b>}
          {tracks.length === 1 ? "1 track" : `${tracks.length} tracks`}
        </span>
      </header>
      {tracks.length === 0 ? (
        <p className="mixer-empty">This clip has no audio tracks.</p>
      ) : (
        <div className="strips">
          {tracks.map((t, i) => {
            const s = settings[i] ?? DEFAULT_TRACK;
            return (
              <div className="strip" key={t.index}>
                <div className="strip-label" title={`${t.name} — ${t.hint}`}>
                  <b>{t.name}</b>
                </div>
                <div className="toggles">
                  <button
                    type="button"
                    className="toggle"
                    aria-pressed={s.mono}
                    onClick={() => onChange(i, { mono: !s.mono })}
                    title="Play the average of left and right in both ears"
                  >
                    Mono
                  </button>
                  {hasDehum(t) && (
                    <button
                      type="button"
                      className="toggle toggle-drawn"
                      aria-label="Dehum"
                      aria-pressed={s.effects.dehum ?? false}
                      onClick={() => onChange(i, { effects: { ...s.effects, dehum: !s.effects.dehum } })}
                      title="Dehum: take out 60 Hz mains hum and the rumble below it"
                    >
                      <LowCutIcon />
                    </button>
                  )}
                </div>
                <div className="strip-body">
                  <Scale />
                  <Fader db={s.db} label={t.name} onChange={(db) => onChange(i, { db })} />
                  {meter(i)}
                </div>
              </div>
            );
          })}
          <div className="strip strip-out">
            <div className="strip-label">
              <b>Out</b>
            </div>
            <button
              type="button"
              className="clip-light"
              ref={clipLight}
              onClick={() => showClipped(false)}
              title="Turns red when the mix passes full scale and clips. Click to clear it."
            >
              <span>Clip</span>
            </button>
            <div className="strip-body">{meter(tracks.length)}</div>
          </div>
        </div>
      )}
      {said?.note && (
        <p className="mixer-note" role="status">
          <b>{said.title}</b>
          {said.note}
        </p>
      )}
    </aside>
  );
});
