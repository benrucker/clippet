import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import type { ClipInfo, EncoderInfo, ExportResult, TrackSetting } from '@shared/types';
import { BackIcon, PauseIcon, PlayIcon } from '../components/Icons';
import { MixerPanel, type MixerPanelHandle } from '../components/MixerPanel';
import { MIN_SELECTION, Timeline, type TimelineHandle } from '../components/Timeline';
import { api, config, mediaUrl, pcmUrl, saveConfig } from '../lib/api';
import { baseName, clock } from '../lib/format';
import { ClipTooLongError, Mixer } from '../lib/mixer';
import { posterFor } from '../lib/thumbs';
import { torn } from '../lib/torn';

interface Props {
  clipPath: string;
  onBack: () => void;
  onExported: (result: ExportResult & { ok: true }) => void | Promise<void>;
}

const DEFAULT_TRACK: TrackSetting = { db: 0, mono: false };
const INVALID_NAME = /[<>:"/\\|?*\u0000-\u001f]/;

const isTyping = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);

export function Editor({ clipPath, onBack, onExported }: Props): JSX.Element {
  const [info, setInfo] = useState<ClipInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [settings, setSettings] = useState<TrackSetting[]>([]);
  const [audioNote, setAudioNote] = useState<string | undefined>();
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [decoded, setDecoded] = useState(false);
  const [name, setName] = useState(() => baseName(clipPath));
  const [encoder, setEncoder] = useState<EncoderInfo | null>(null);
  const [exporting, setExporting] = useState<{ fraction: number; encoder: string } | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const video = useRef<HTMLVideoElement>(null);
  const mixer = useRef<Mixer | null>(null);
  const timeline = useRef<TimelineHandle>(null);
  const panel = useRef<MixerPanelHandle>(null);
  const timeText = useRef<HTMLSpanElement>(null);

  // The transport lives in refs: it changes every frame and must never wait on React.
  const cur = useRef(0);
  const last = useRef(0);
  const pendingSeek = useRef<number | null>(null);
  const resumeAfterScrub = useRef(false);
  const trim = useRef({ start: 0, end: 0, duration: 0 });
  trim.current = { start, end, duration: info?.duration ?? 0 };
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const busy = useRef(false);
  busy.current = exporting !== null;
  /** Where to park the playhead once a restored selection has rendered. */
  const restoreAt = useRef<number | null>(null);
  const trimTimer = useRef<number | null>(null);

  // ---- remembering the selection --------------------------------------------

  const saveTrim = useCallback(() => {
    if (trimTimer.current === null) return;
    clearTimeout(trimTimer.current);
    trimTimer.current = null;
    const { start: s, end: e, duration: d } = trim.current;
    if (!(d > 0)) return;
    api.setTrim(clipPath, s <= 0.001 && e >= d - 0.001 ? null : { start: s, end: e });
  }, [clipPath]);

  /** Called on every change to the selection; a drag settles into one write. */
  const trimChanged = useCallback(() => {
    if (trimTimer.current !== null) clearTimeout(trimTimer.current);
    trimTimer.current = window.setTimeout(saveTrim, 400);
  }, [saveTrim]);

  // Leaving the editor must not lose a change that is still waiting to be written.
  useEffect(() => saveTrim, [saveTrim]);

  // ---- loading -------------------------------------------------------------

  useEffect(() => {
    let live = true;
    api.probe(clipPath).then(
      (i) => {
        if (!live) return;
        setInfo(i);
        // A selection left on this clip earlier comes back with it.
        const e = Math.min(i.trim?.end ?? i.duration, i.duration);
        const s = Math.min(i.trim?.start ?? 0, Math.max(0, e - MIN_SELECTION));
        setStart(s);
        setEnd(e);
        if (s > 0) restoreAt.current = s;
        // The microphone records on one side only, so it starts in mono unless the
        // user has chosen otherwise for that track.
        setSettings(
          i.audio.map((t, n) => ({
            db: config.tracks[n]?.db ?? DEFAULT_TRACK.db,
            mono: config.monoChoice?.[n] ?? t.mic,
          })),
        );
      },
      (e: unknown) => live && setLoadError(e instanceof Error ? e.message : String(e)),
    );
    void api.encoder().then((e) => live && setEncoder(e));
    return () => {
      live = false;
    };
  }, [clipPath]);

  useEffect(() => {
    if (!info || info.audio.length === 0) return;
    let live = true;
    let loaded: Mixer | null = null;
    void Mixer.get().then((m) => {
      if (!live) return;
      try {
        m.load(
          info.audio.map((a) => pcmUrl(info.path, a.index, a.channels)),
          info.duration,
          settingsRef.current,
        );
        loaded = mixer.current = m;
        const v = video.current;
        if (v && !v.paused && v.readyState >= 3) m.play(v.currentTime);
      } catch (e) {
        setAudioNote(
          e instanceof ClipTooLongError
            ? 'This clip is too long to preview its audio. The mix below still applies to the export.'
            : 'Audio preview is unavailable for this clip.',
        );
      }
    });
    return () => {
      live = false;
      loaded?.unload();
      mixer.current = null;
    };
  }, [info]);

  // ---- transport -----------------------------------------------------------

  const showTime = useCallback((t: number) => {
    timeline.current?.setPlayhead(t);
    const text = clock(t);
    if (timeText.current && timeText.current.textContent !== text) timeText.current.textContent = text;
  }, []);

  const seekTo = useCallback(
    (time: number) => {
      const v = video.current;
      const d = trim.current.duration;
      if (!v || !(d > 0)) return;
      const t = Math.min(d, Math.max(0, time));
      cur.current = last.current = t;
      // Never queue seeks: while one is in flight only the newest target is kept.
      if (v.seeking) pendingSeek.current = t;
      else v.currentTime = t;
      const m = mixer.current;
      if (m?.playing) m.seek(t);
      showTime(t);
    },
    [showTime],
  );

  const pause = useCallback(() => {
    video.current?.pause();
    mixer.current?.pause();
  }, []);

  const play = useCallback(() => {
    const v = video.current;
    const { start: s, end: e, duration: d } = trim.current;
    if (!v || !(d > 0) || busy.current) return;
    // Sitting on the out point (or the very end) means "play the selection again".
    if (Math.abs(cur.current - e) < 0.05 || cur.current >= d - 0.05) seekTo(s);
    void v.play().catch(() => undefined);
  }, [seekTo]);

  const toggle = useCallback(() => {
    if (video.current?.paused === false) pause();
    else play();
  }, [pause, play]);

  const markStart = useCallback(() => {
    const { end: e, duration: d } = trim.current;
    const s = Math.min(cur.current, d - MIN_SELECTION);
    setStart(Math.max(0, s));
    if (s > e - MIN_SELECTION) setEnd(d);
    trimChanged();
  }, [trimChanged]);

  const markEnd = useCallback(() => {
    const { start: s } = trim.current;
    const e = Math.max(cur.current, MIN_SELECTION);
    setEnd(e);
    if (e < s + MIN_SELECTION) setStart(0);
    trimChanged();
  }, [trimChanged]);

  // Open a trimmed clip on the first frame of its selection, not of the file.
  useEffect(() => {
    const t = restoreAt.current;
    if (!info || t === null) return;
    restoreAt.current = null;
    seekTo(t);
  }, [info, seekTo]);

  // One loop drives the playhead, the meters, the waveforms and A/V sync.
  useEffect(() => {
    let raf = 0;
    let prev = performance.now();
    let lastDraw = 0;
    let steer = 0;
    const idle = new Float32Array(2);
    const frame = (now: number): void => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - prev) / 1000);
      prev = now;
      const v = video.current;
      const m = mixer.current;
      if (v && !v.paused && !v.seeking && pendingSeek.current === null) {
        const t = v.currentTime;
        const e = trim.current.end;
        if (last.current < e - 0.001 && t >= e) {
          pause();
          seekTo(e);
        } else {
          cur.current = last.current = t;
          showTime(t);
          if (m?.playing && v.readyState >= 3) {
            // The audio clock is the reference. The (muted) picture is steered onto it
            // with a small rate change, engaged only when it has wandered and released
            // once it is back: rate changes are not free, so they must be rare.
            const drift = t - m.heardTime();
            if (Math.abs(drift) > 0.2) {
              m.seek(t + m.latency);
              steer = 0;
            } else if (steer === 0) {
              if (Math.abs(drift) > 0.03) steer = drift > 0 ? -1 : 1;
            } else if (drift * steer > -0.006) {
              steer = 0;
            }
            const rate = 1 + steer * 0.03;
            if (v.playbackRate !== rate) v.playbackRate = rate;
          }
        }
      }
      panel.current?.tick(m ? m.levels : idle, dt);
      if (m?.peaksDirty && now - lastDraw > 90) {
        m.peaksDirty = false;
        lastDraw = now;
        timeline.current?.redraw();
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [pause, seekTo, showTime]);

  // ---- keyboard ------------------------------------------------------------

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target) || busy.current) return;
      let handled = true;
      switch (e.key.length === 1 ? e.key.toLowerCase() : e.key) {
        case 'j':
          seekTo(cur.current - 10);
          break;
        case 'l':
          seekTo(cur.current + 10);
          break;
        case 'ArrowLeft':
          seekTo(cur.current - 5);
          break;
        case 'ArrowRight':
          seekTo(cur.current + 5);
          break;
        case 'k':
        case ' ':
          if (!e.repeat) toggle();
          break;
        case 'i':
          markStart();
          break;
        case 'o':
          markEnd();
          break;
        default:
          handled = false;
      }
      if (handled) e.preventDefault();
    };
    // Space must not also "click" whichever button happens to hold focus.
    const onKeyUp = (e: KeyboardEvent): void => {
      if (e.key === ' ' && !isTyping(e.target)) e.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [seekTo, toggle, markStart, markEnd]);

  // ---- mixer ---------------------------------------------------------------

  const changeTrack = useCallback((track: number, patch: Partial<TrackSetting>) => {
    const next = settingsRef.current.slice();
    next[track] = { ...next[track], ...patch };
    settingsRef.current = next;
    setSettings(next);
    mixer.current?.setTrack(track, next[track]);
    // Settings are remembered per track position, for every clip.
    const saved = config.tracks.slice();
    for (let i = 0; i <= track; i++) saved[i] ??= { ...DEFAULT_TRACK };
    saved[track] = next[track];
    const patchOut: Partial<typeof config> = { tracks: saved };
    if (patch.mono !== undefined) {
      const choice = (config.monoChoice ?? []).slice();
      for (let i = 0; i < track; i++) choice[i] ??= null;
      choice[track] = patch.mono;
      patchOut.monoChoice = choice;
    }
    saveConfig(patchOut);
  }, []);

  // ---- export --------------------------------------------------------------

  const trimmedName = name.trim();
  const nameProblem = !trimmedName
    ? 'Give the export a name.'
    : INVALID_NAME.test(trimmedName)
      ? 'A file name can’t contain < > : " / \\ | ? *'
      : null;

  const runExport = async (): Promise<void> => {
    if (!info || nameProblem || busy.current) return;
    pause();
    // Written now so nothing is still pending when the export replaces the file.
    saveTrim();
    setExportError(null);
    setExporting({ fraction: 0, encoder: encoder?.label ?? '' });
    const off = api.onExportProgress((p) => setExporting(p));
    let result: ExportResult;
    try {
      result = await api.exportClip({ path: info.path, start, end, name: trimmedName, tracks: settings });
    } catch (e) {
      result = { ok: false, cancelled: false, error: e instanceof Error ? e.message : String(e) };
    }
    off();
    if (result.ok) {
      await onExported(result);
      return;
    }
    setExporting(null);
    if (!result.cancelled) setExportError(result.error);
  };

  // ---- render --------------------------------------------------------------

  const trackNames = useMemo(() => info?.audio.map((a) => a.name) ?? [], [info]);
  const sheet = useMemo(() => torn(`render:${clipPath}`, { top: 6, bottom: 8, left: 4, right: 4 }), [clipPath]);
  const duration = info?.duration ?? 0;
  const whole = start <= 0.001 && end >= duration - 0.001;

  if (loadError) {
    return (
      <main className="view editor-failed">
        <div className="empty">
          <h2>This clip can’t be opened</h2>
          <p>{loadError}</p>
          <button type="button" className="btn" onClick={onBack}>
            <BackIcon /> Back to clips
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="view editor">
      <section className="stage">
        <div className="screen" style={{ viewTransitionName: 'hero-clip' }}>
          <video
            ref={video}
            src={mediaUrl(clipPath)}
            // The thumbnail stands in only until the first real frame is ready.
            poster={decoded ? undefined : posterFor(clipPath)}
            onLoadedData={() => setDecoded(true)}
            muted
            playsInline
            preload="auto"
            disablePictureInPicture
            onClick={toggle}
            onPlay={() => setPlaying(true)}
            onPause={() => {
              setPlaying(false);
              mixer.current?.pause();
            }}
            onEnded={() => {
              setPlaying(false);
              mixer.current?.pause();
            }}
            onWaiting={() => mixer.current?.pause()}
            onPlaying={(e) => mixer.current?.play(e.currentTarget.currentTime)}
            onSeeked={(e) => {
              const t = pendingSeek.current;
              if (t === null) return;
              pendingSeek.current = null;
              e.currentTarget.currentTime = t;
            }}
            onError={() => setLoadError('The video could not be decoded for preview.')}
          />
        </div>

        <div className="transport">
          <button type="button" className="play" onClick={toggle} disabled={!info} title="Play / pause (K)">
            {playing ? <PauseIcon width={20} height={20} /> : <PlayIcon width={20} height={20} />}
          </button>
          <div className="time">
            <span ref={timeText}>0:00.00</span>
            <small>/ {clock(duration)}</small>
          </div>
          <div className="selection">
            <small>{whole ? 'Whole clip' : 'Selection'}</small>
            <span>
              {clock(start)} → {clock(end)} · {(end - start).toFixed(1)} s
            </span>
          </div>
          <button type="button" className="btn" onClick={markStart} disabled={!info} title="Start the clip at the playhead (I)">
            Set start
          </button>
          <button type="button" className="btn" onClick={markEnd} disabled={!info} title="End the clip at the playhead (O)">
            Set end
          </button>
        </div>

        <Timeline
          ref={timeline}
          duration={duration}
          start={start}
          end={end}
          trackNames={trackNames}
          settings={settings}
          mixer={mixer}
          disabled={!info}
          onScrubStart={() => {
            resumeAfterScrub.current = video.current?.paused === false;
            pause();
          }}
          onScrub={seekTo}
          onScrubEnd={() => {
            if (resumeAfterScrub.current) play();
          }}
          onTrim={(s, e, moved) => {
            setStart(s);
            setEnd(e);
            trimChanged();
            // Show the frame under the handle while it is dragged.
            if (video.current?.paused !== false) seekTo(moved === 'in' ? s : e);
          }}
        />

        <p className="keys" aria-hidden>
          <kbd>J</kbd>
          <kbd>L</kbd> ±10 s <kbd>K</kbd> play / pause <kbd>←</kbd>
          <kbd>→</kbd> ±5 s <kbd>I</kbd>
          <kbd>O</kbd> set start / end
        </p>
      </section>

      <div className="side">
        <MixerPanel ref={panel} tracks={info?.audio ?? []} settings={settings} note={info ? audioNote : ' '} onChange={changeTrack} />

        <section className="export">
          <label htmlFor="export-name">Export as</label>
          <div className={`field${nameProblem ? ' is-invalid' : ''}`}>
            <input
              id="export-name"
              value={name}
              spellCheck={false}
              autoComplete="off"
              maxLength={180}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void runExport();
                if (e.key === 'Escape') e.currentTarget.blur();
              }}
            />
            <span>.mp4</span>
          </div>
          {(nameProblem || exportError) && <p className="export-error">{nameProblem ?? exportError}</p>}
          <button type="button" className="btn btn-primary" onClick={() => void runExport()} disabled={!info || !!nameProblem}>
            Export
          </button>
          <p className="export-note">
            {encoder && (
              <span className={`enc${encoder.gpu ? ' is-gpu' : ''}`}>{encoder.gpu ? 'GPU' : 'CPU'}</span>
            )}
            {encoder ? `${encoder.label} · ` : ''}original moves to <b>archived</b>
          </p>
        </section>
      </div>

      {exporting && (
        <div className="render" role="dialog" aria-label="Rendering">
          <div className="sheet render-sheet">
            <div className="sheet-core" style={{ clipPath: sheet.outer }} />
            <div className="sheet-face" style={{ clipPath: sheet.inner }}>
              <p className="kicker">Rendering · {exporting.encoder || 'starting'}</p>
              <p className="render-pct">
                {Math.round(exporting.fraction * 100)}
                <small>%</small>
              </p>
              <div className="render-bar">
                <i style={{ transform: `scaleX(${Math.min(1, Math.max(0, exporting.fraction)).toFixed(4)})` }} />
              </div>
              <p className="render-name">{trimmedName}.mp4</p>
              <button type="button" className="btn" onClick={() => api.cancelExport()}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
