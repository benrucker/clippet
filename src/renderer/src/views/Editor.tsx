import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from "react";
import type { Clip, ExportRequest, ProbeResult } from "@shared/types";
import { CantOpen } from "../components/CantOpen";
import { KeyLegend } from "../components/KeyLegend";
import { MixerPanel, type MixerPanelHandle } from "../components/MixerPanel";
import { PlayButton, PlayFromStartButton } from "../components/PlayButton";
import { Screen } from "../components/Screen";
import { Timeline, type TimelineHandle, type TimelineMark } from "../components/Timeline";
import { clock } from "../lib/format";
import { isWholeClip, restoreTrim } from "../lib/selection";
import { ExportPanel } from "./editor/ExportPanel";
import { useAudio } from "./editor/useAudio";
import { useDragPicture } from "./editor/useDragPicture";
import { useExport, type ExportFailure } from "./editor/useExport";
import { useSelection } from "./editor/useSelection";
import { useShortcuts } from "./editor/useShortcuts";
import { useTransport } from "./editor/useTransport";

interface Props {
  /** The game the recording is of. A recording with no mix of its own opens with its game's. */
  game: string;
  recordingPath: string;
  /** What reading the recording gave. It is read before the editor opens, so the editor opens whole. */
  opened: ProbeResult;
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

export function Editor({
  game,
  recordingPath,
  opened,
  cuts,
  onBack,
  rendering,
  failure,
  onExport,
}: Props): JSX.Element {
  const info = opened.ok ? opened.info : null;
  const [undecodable, setUndecodable] = useState<string | null>(null);
  const loadError = opened.ok ? undecodable : opened.error;

  const video = useRef<HTMLVideoElement>(null);
  const timeline = useRef<TimelineHandle>(null);
  const panel = useRef<MixerPanelHandle>(null);
  const timeText = useRef<HTMLSpanElement>(null);
  /** The waveforms as the timeline last drew them: which version of the mixer's, and when. */
  const drawn = useRef({ version: 0, at: 0 });

  const selection = useSelection(recordingPath, info);
  const audio = useAudio(info, video, game);
  const { mixer } = audio;
  const { dragPicture, dragCanvas } = useDragPicture(info, video);

  const showTime = useCallback((t: number) => {
    timeline.current?.setPlayhead(t);
    const text = clock(t);
    if (timeText.current && timeText.current.textContent !== text) timeText.current.textContent = text;
  }, []);

  // Meters every frame; waveforms as they decode, but not more often than they can be read.
  const onFrame = useCallback(
    (dt: number, now: number) => {
      const m = mixer.current;
      panel.current?.tick(m ? m.takeLevels() : NO_LEVELS, dt);
      if (m && m.peaksVersion !== drawn.current.version && now - drawn.current.at > 90) {
        drawn.current = { version: m.peaksVersion, at: now };
        timeline.current?.redraw();
      }
    },
    [mixer],
  );

  const transport = useTransport({
    video,
    mixer,
    dragPicture,
    selection: selection.latest,
    onTime: showTime,
    onFrame,
  });
  const { seekTo, dragTo, pause, toggle, timeNow } = transport;

  // Open a trimmed recording on the first frame of its selection, not of the file.
  useEffect(() => {
    const { start } = selection.latest.current;
    if (info && start > 0) seekTo(start);
  }, [info, selection.latest, seekTo]);

  const { markIn: markSelectionIn, markOut: markSelectionOut } = selection;
  const markIn = useCallback(() => markSelectionIn(timeNow()), [markSelectionIn, timeNow]);
  const markOut = useCallback(() => markSelectionOut(timeNow()), [markSelectionOut, timeNow]);
  const skip = useCallback((seconds: number) => seekTo(timeNow() + seconds), [seekTo, timeNow]);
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
      <CantOpen title="This recording can’t be opened" reason={loadError} back="Back to recordings" onBack={onBack} />
    );
  }

  return (
    <main className="view editor">
      <section className="stage">
        <Screen
          path={recordingPath}
          video={video}
          dragCanvas={dragCanvas}
          // Silent, because the mixer plays the audio. Without a mixer the video plays its own.
          muted={audio.fallback !== "video"}
          onClick={toggle}
          onError={() => setUndecodable("The video could not be decoded for preview.")}
          {...transport.videoEvents}
        />

        <div className="transport">
          <PlayButton playing={transport.playing} waiting={transport.waiting} disabled={!info} onToggle={toggle} />
          <PlayFromStartButton
            of={isWholeClip(selection.trim, duration) ? "the recording" : "the selection"}
            disabled={!info}
            onPlay={transport.playFromStart}
          />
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
            <span>Set start</span>
          </button>
          <button
            type="button"
            className="btn"
            onClick={markOut}
            disabled={!info}
            title="End the clip at the playhead (O)"
          >
            <span>Set end</span>
          </button>
          <KeyLegend trimming />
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
          onScrubStart={transport.holdForScrub}
          onScrub={dragTo}
          onTrim={(trim, moved) => {
            selection.change(trim);
            // Show the frame under the handle while it is dragged.
            if (video.current?.paused !== false) dragTo(moved === "in" ? trim.start : trim.end);
          }}
          onDragEnd={transport.dragEnd}
        />
      </section>

      <div className="side">
        <MixerPanel
          ref={panel}
          tracks={info?.audio ?? []}
          settings={audio.settings}
          fallback={audio.fallback}
          onChange={audio.change}
        />
        <ExportPanel exporter={exporter} />
      </div>
    </main>
  );
}
