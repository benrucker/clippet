import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from "react";
import type { Clip, ExportRequest, RecordingInfo } from "@shared/types";
import { mediaUrl } from "@shared/urls";
import { BackIcon, PauseIcon, PlayIcon, SpinnerIcon } from "../components/Icons";
import { MixerPanel, type MixerPanelHandle } from "../components/MixerPanel";
import { Timeline, type TimelineHandle, type TimelineMark } from "../components/Timeline";
import { api } from "../lib/api";
import { clock } from "../lib/format";
import { isWholeClip, restoreTrim } from "../lib/selection";
import { posterFor } from "../lib/thumbs";
import { ExportPanel } from "./editor/ExportPanel";
import { useAudio } from "./editor/useAudio";
import { useExport, type ExportFailure } from "./editor/useExport";
import { useSelection } from "./editor/useSelection";
import { useShortcuts } from "./editor/useShortcuts";
import { useTransport } from "./editor/useTransport";

interface Props {
  recordingPath: string;
  /** The clips already cut from this recording. The timeline marks the part each one holds. */
  cuts: Clip[];
  onBack: () => void;
  /** The name of the export that is running, if one is. It may be a clip of this recording. */
  rendering: string | null;
  /** The last export from this recording, if it failed and has not been dismissed. */
  failure: ExportFailure | null;
  /** Runs the export and leaves the editor. */
  onExport: (req: ExportRequest) => void;
}

/** What the meters are fed while there is no mixer to read. */
const NO_LEVELS = new Float32Array(2);

export function Editor({ recordingPath, cuts, onBack, rendering, failure, onExport }: Props): JSX.Element {
  const [info, setInfo] = useState<RecordingInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [decoded, setDecoded] = useState(false);

  const video = useRef<HTMLVideoElement>(null);
  const timeline = useRef<TimelineHandle>(null);
  const panel = useRef<MixerPanelHandle>(null);
  const timeText = useRef<HTMLSpanElement>(null);
  const lastWaveform = useRef(0);

  useEffect(() => {
    let live = true;
    void api.probe(recordingPath).then((r) => {
      if (!live) return;
      if (r.ok) setInfo(r.info);
      else setLoadError(r.error);
    });
    return () => {
      live = false;
    };
  }, [recordingPath]);

  const selection = useSelection(recordingPath, info);
  const audio = useAudio(info, video);
  const { mixer } = audio;

  const showTime = useCallback((t: number) => {
    timeline.current?.setPlayhead(t);
    const text = clock(t);
    if (timeText.current && timeText.current.textContent !== text) timeText.current.textContent = text;
  }, []);

  // Meters every frame; waveforms as they decode, but not more often than they can be read.
  const onFrame = useCallback(
    (dt: number, now: number) => {
      const m = mixer.current;
      panel.current?.tick(m ? m.levels : NO_LEVELS, dt);
      if (m?.peaksDirty && now - lastWaveform.current > 90) {
        m.peaksDirty = false;
        lastWaveform.current = now;
        timeline.current?.redraw();
      }
    },
    [mixer],
  );

  const transport = useTransport({ video, mixer, selection: selection.latest, onTime: showTime, onFrame });
  const { seekTo, pause, toggle, time } = transport;

  // Open a trimmed recording on the first frame of its selection, not of the file.
  useEffect(() => {
    const { start } = selection.latest.current;
    if (info && start > 0) seekTo(start);
  }, [info, selection.latest, seekTo]);

  const { markIn: markSelectionIn, markOut: markSelectionOut } = selection;
  const markIn = useCallback(() => markSelectionIn(time.current), [markSelectionIn, time]);
  const markOut = useCallback(() => markSelectionOut(time.current), [markSelectionOut, time]);
  const skip = useCallback((seconds: number) => seekTo(time.current + seconds), [seekTo, time]);
  useShortcuts({ skip, toggle, markIn, markOut });

  const exporter = useExport({
    recordingPath,
    info,
    trim: selection.trim,
    settings: audio.settings,
    rendering,
    failure,
    onExport: (req) => {
      pause();
      // Written now, so the selection that was exported is the one the recording reopens with.
      selection.flush();
      onExport(req);
    },
  });

  const trackNames = useMemo(() => info?.audio.map((a) => a.name) ?? [], [info]);
  const duration = info?.duration ?? 0;
  const marks = cuts.flatMap((c): TimelineMark[] => (c.range ? [{ id: c.path, name: c.name, ...c.range }] : []));
  const selectMark = (mark: TimelineMark): void => {
    const trim = restoreTrim(mark, duration);
    selection.change(trim);
    seekTo(trim.start);
  };
  const { start, end } = selection.trim;

  if (loadError) {
    return (
      <main className="view editor-failed">
        <div className="empty">
          <h2>This recording can’t be opened</h2>
          <p>{loadError}</p>
          <button type="button" className="btn" onClick={onBack}>
            <BackIcon /> Back to recordings
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="view editor">
      <section className="stage">
        <div className="screen" style={{ viewTransitionName: "hero-clip" }}>
          <video
            ref={video}
            src={mediaUrl(recordingPath)}
            // The thumbnail stands in only until the first real frame is ready.
            poster={decoded ? undefined : posterFor(recordingPath)}
            onLoadedData={() => setDecoded(true)}
            // Silent, because the mixer plays the audio. Without a mixer the video plays its own.
            muted={audio.fallback !== "video"}
            playsInline
            preload="auto"
            disablePictureInPicture
            onClick={toggle}
            onError={() => setLoadError("The video could not be decoded for preview.")}
            {...transport.videoEvents}
          />
        </div>

        <div className="transport">
          <button
            type="button"
            className="play"
            onClick={toggle}
            disabled={!info}
            title="Play / pause (K)"
            aria-busy={transport.waiting}
          >
            {transport.waiting ? (
              <SpinnerIcon width={20} height={20} />
            ) : transport.playing ? (
              <PauseIcon width={20} height={20} />
            ) : (
              <PlayIcon width={20} height={20} />
            )}
          </button>
          <div className="time">
            <span ref={timeText}>0:00.00</span>
            <small>/ {clock(duration)}</small>
          </div>
          <div className="selection">
            <small>{isWholeClip(selection.trim, duration) ? "Whole recording" : "Selection"}</small>
            <span>
              {clock(start)} → {clock(end)} · {(end - start).toFixed(1)} s
            </span>
          </div>
          <button
            type="button"
            className="btn"
            onClick={markIn}
            disabled={!info}
            title="Start the clip at the playhead (I)"
          >
            Set start
          </button>
          <button
            type="button"
            className="btn"
            onClick={markOut}
            disabled={!info}
            title="End the clip at the playhead (O)"
          >
            Set end
          </button>
        </div>

        <Timeline
          ref={timeline}
          duration={duration}
          trim={selection.trim}
          marks={marks}
          onMark={selectMark}
          trackNames={trackNames}
          settings={audio.settings}
          mixer={mixer}
          disabled={!info}
          onScrubStart={transport.scrubStart}
          onScrub={seekTo}
          onScrubEnd={transport.scrubEnd}
          onTrim={(trim, moved) => {
            selection.change(trim);
            // Show the frame under the handle while it is dragged.
            if (video.current?.paused !== false) seekTo(moved === "in" ? trim.start : trim.end);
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
        <MixerPanel
          ref={panel}
          tracks={info?.audio ?? null}
          settings={audio.settings}
          fallback={audio.fallback}
          onChange={audio.change}
        />
        <ExportPanel exporter={exporter} />
      </div>
    </main>
  );
}
