import { useCallback, useRef, useState, type JSX, type PointerEvent as ReactPointerEvent } from "react";
import type { Clip, Trim } from "@shared/types";
import { mediaUrl } from "@shared/urls";
import { BackIcon, FolderIcon, PauseIcon, PlayIcon } from "../components/Icons";
import { api } from "../lib/api";
import { baseName, clock, rangeText } from "../lib/format";
import type { Mixer } from "../lib/mixer";
import { posterFor } from "../lib/thumbs";
import { useShortcuts } from "./editor/useShortcuts";
import { useTransport } from "./editor/useTransport";

interface Props {
  clipPath: string;
  /** The clip as the library lists it. Missing until the library has been scanned. */
  clip: Clip | undefined;
  /** Start playing as the player opens. Off when the app reopens on a clip, which would start sound unasked. */
  autoPlay: boolean;
  onBack: () => void;
  /** Opens the recording at this path in the editor, with the clip's part selected. */
  onOpenRecording: (recording: string, part: Trim | null) => void;
}

const nothingPerFrame = (): void => {};

/** Plays one clip. There is nothing to set here: a clip is a finished file. */
export function Player({ clipPath, clip, autoPlay, onBack, onOpenRecording }: Props): JSX.Element {
  const [duration, setDuration] = useState(0);
  const [decoded, setDecoded] = useState(false);
  const [failed, setFailed] = useState(false);

  const video = useRef<HTMLVideoElement>(null);
  // A clip has one audio track, already mixed, so the video plays its own sound and there is no mixer.
  const mixer = useRef<Mixer | null>(null);
  /** The whole clip, in the shape the transport plays a selection in. */
  const whole = useRef({ start: 0, end: 0, duration: 0 });
  const bar = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLElement>(null);
  const timeText = useRef<HTMLSpanElement>(null);
  const scrubbing = useRef(false);

  const showTime = useCallback((t: number) => {
    const d = whole.current.duration;
    if (fill.current) fill.current.style.transform = `scaleX(${d > 0 ? Math.min(1, t / d) : 0})`;
    const text = clock(t);
    if (timeText.current && timeText.current.textContent !== text) timeText.current.textContent = text;
  }, []);

  const transport = useTransport({ video, mixer, selection: whole, onTime: showTime, onFrame: nothingPerFrame });
  const { seekTo, toggle, time } = transport;
  const skip = useCallback((seconds: number) => seekTo(time.current + seconds), [seekTo, time]);
  useShortcuts({ skip, toggle });

  const timeAt = (clientX: number): number => {
    const rect = bar.current?.getBoundingClientRect();
    if (!rect || !(rect.width > 0)) return 0;
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) * whole.current.duration;
  };
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0 || !(duration > 0)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
    scrubbing.current = true;
    transport.scrubStart();
    seekTo(timeAt(e.clientX));
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (scrubbing.current) seekTo(timeAt(e.clientX));
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (!scrubbing.current) return;
    scrubbing.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    transport.scrubEnd();
  };

  if (failed) {
    return (
      <main className="view editor-failed">
        <div className="empty">
          <h2>This clip can’t be played</h2>
          <p>The video could not be decoded.</p>
          <button type="button" className="btn" onClick={onBack}>
            <BackIcon /> Back to clips
          </button>
        </div>
      </main>
    );
  }

  const recording = clip?.recording ?? null;
  const part = clip?.range ?? null;

  return (
    <main className="view editor player">
      <section className="stage">
        <div className="screen" style={{ viewTransitionName: "hero-clip" }}>
          <video
            ref={video}
            src={mediaUrl(clipPath)}
            // The thumbnail stands in only until the first real frame is ready.
            poster={decoded ? undefined : posterFor(clipPath)}
            autoPlay={autoPlay}
            playsInline
            preload="auto"
            disablePictureInPicture
            onClick={toggle}
            onLoadedMetadata={(e) => {
              const d = e.currentTarget.duration;
              if (!Number.isFinite(d)) return;
              whole.current = { start: 0, end: d, duration: d };
              setDuration(d);
            }}
            onLoadedData={() => setDecoded(true)}
            onError={() => setFailed(true)}
            {...transport.videoEvents}
          />
        </div>

        <div
          className="seek"
          ref={bar}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <i ref={fill} />
        </div>

        <div className="transport">
          <button type="button" className="play" onClick={toggle} disabled={!(duration > 0)} title="Play / pause (K)">
            {transport.playing ? <PauseIcon width={20} height={20} /> : <PlayIcon width={20} height={20} />}
          </button>
          <div className="time">
            <span ref={timeText}>0:00.00</span>
            <small>/ {clock(duration)}</small>
          </div>
          <div className="player-tools">
            {/* Said only when there is something to say: where it came from, or that its recording is gone. */}
            {clip?.source && (
              <div className="selection">
                <small>{recording ? "Cut from" : "Recording gone"}</small>
                <span>
                  {recording ? baseName(recording) : clip.source}
                  {part && ` · ${rangeText(part)}`}
                </span>
              </div>
            )}
            {recording && (
              <button
                type="button"
                className="btn"
                onClick={() => onOpenRecording(recording, part)}
                title={
                  part
                    ? "Open the recording in the editor, with this part selected"
                    : "Open the recording in the editor"
                }
              >
                Open recording
              </button>
            )}
            <button type="button" className="btn" onClick={() => api.showInFolder(clipPath)}>
              <FolderIcon width={14} height={14} /> Show in folder
            </button>
          </div>
        </div>

        <p className="keys" aria-hidden>
          <kbd>J</kbd>
          <kbd>L</kbd> ±10 s <kbd>K</kbd> play / pause <kbd>←</kbd>
          <kbd>→</kbd> ±5 s
        </p>
      </section>
    </main>
  );
}
