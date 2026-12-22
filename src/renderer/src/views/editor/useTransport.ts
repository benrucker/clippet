import { useCallback, useEffect, useMemo, useRef, useState, type RefObject, type SyntheticEvent } from "react";
import type { Trim } from "@shared/types";
import type { DragPicture } from "../../lib/dragPicture";
import type { Mixer } from "../../lib/mixer";

interface Options {
  video: RefObject<HTMLVideoElement | null>;
  mixer: RefObject<Mixer | null>;
  /** Shows the picture during a drag, so that the video does not have to seek until it ends. */
  dragPicture?: RefObject<DragPicture | null>;
  /** The selection and the clip's length, read as playback runs. */
  selection: RefObject<Trim & { duration: number }>;
  /** The playhead moved. Called from the animation loop, so it must not go through React state. */
  onTime: (time: number) => void;
  /** Called once per animation frame, after the transport has been brought up to date. */
  onFrame: (dt: number, now: number) => void;
}

type VideoEvent = SyntheticEvent<HTMLVideoElement>;

export interface Transport {
  playing: boolean;
  /** Playing, but the picture is being held until the audio there has loaded. */
  waiting: boolean;
  /** Where the playhead is, in seconds. */
  time: RefObject<number>;
  seekTo: (time: number) => void;
  /** Move the playhead as part of a drag. The picture follows as well as it can. */
  dragTo: (time: number) => void;
  pause: () => void;
  toggle: () => void;
  /** Play from the start of the selection, wherever the playhead is and whether or not it is playing. */
  playFromStart: () => void;
  /** Hold playback until `dragEnd`. For a drag of the playhead, which playback would pull away from the pointer. */
  holdForScrub: () => void;
  /** The drag is over. Brings the video to the playhead, and picks playback up again if it was held. */
  dragEnd: () => void;
  /** Spread onto the <video>: keeps the transport and the mixer in step with the element. */
  videoEvents: {
    onPlay: () => void;
    onPause: () => void;
    onEnded: () => void;
    onWaiting: () => void;
    onPlaying: (e: VideoEvent) => void;
    onSeeked: (e: VideoEvent) => void;
  };
}

/**
 * Playback of the picture and the mixer as one transport.
 *
 * Either side can keep the other waiting. When the video stalls, its events
 * pause the mixer. When a streamed clip's audio is not loaded yet, as after a
 * far jump, the loop below holds the picture until it is.
 *
 * Everything that changes per frame lives in refs and is pushed out through
 * `onTime` and `onFrame`: it must never wait on React. `onTime` and `onFrame`
 * have to keep their identity between renders, because the one animation loop
 * is built around them.
 */
export function useTransport({ video, mixer, dragPicture, selection, onTime, onFrame }: Options): Transport {
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const time = useRef(0);
  const pendingSeek = useRef<number | null>(null);
  /** The playhead has been dragged away from the video, which has yet to seek to it. */
  const videoNeedsSeek = useRef(false);
  /** Where the picture is being held for audio that has been asked for. */
  const awaited = useRef<number | null>(null);
  const resumeAfterScrub = useRef(false);

  const moveTo = useCallback(
    (target: number, dragging: boolean) => {
      const v = video.current;
      const d = selection.current.duration;
      if (!v || !(d > 0)) return;
      const t = Math.min(d, Math.max(0, target));
      time.current = t;
      const picture = dragPicture?.current;
      const pictureShowsIt = dragging && picture?.showAt(t) === true;
      if (!dragging) picture?.endDrag();
      videoNeedsSeek.current = pictureShowsIt;
      // Never queue seeks: while one is in flight only the newest target is kept.
      if (pictureShowsIt) pendingSeek.current = null;
      else if (v.seeking) pendingSeek.current = t;
      else v.currentTime = t;
      const m = mixer.current;
      if (m?.playing) m.seek(t);
      else m?.cue(t, !v.paused);
      onTime(t);
    },
    [video, mixer, dragPicture, selection, onTime],
  );
  const seekTo = useCallback((target: number) => moveTo(target, false), [moveTo]);
  const dragTo = useCallback((target: number) => moveTo(target, true), [moveTo]);
  const seekVideoToPlayhead = useCallback(() => {
    if (videoNeedsSeek.current) seekTo(time.current);
  }, [seekTo]);

  const pause = useCallback(() => {
    const v = video.current;
    if (v) {
      v.pause();
      // A picture held for audio is let go, so that it is not still held at the next play.
      if (v.playbackRate === 0) v.playbackRate = 1;
    }
    awaited.current = null;
    setWaiting(false);
    mixer.current?.pause();
  }, [video, mixer]);

  const play = useCallback(() => {
    const v = video.current;
    const { start, end, duration } = selection.current;
    if (!v || !(duration > 0)) return;
    // Sitting on the out point (or the very end) means "play the selection again".
    if (Math.abs(time.current - end) < 0.05 || time.current >= duration - 0.05) seekTo(start);
    else seekVideoToPlayhead();
    void v.play().catch(() => undefined);
  }, [video, selection, seekTo, seekVideoToPlayhead]);

  const toggle = useCallback(() => {
    if (video.current?.paused === false) pause();
    else play();
  }, [video, pause, play]);

  const playFromStart = useCallback(() => {
    const v = video.current;
    const { start, duration } = selection.current;
    if (!v || !(duration > 0)) return;
    seekTo(start);
    void v.play().catch(() => undefined);
  }, [video, selection, seekTo]);

  const holdForScrub = useCallback(() => {
    resumeAfterScrub.current = video.current?.paused === false;
    pause();
  }, [video, pause]);

  const dragEnd = useCallback(() => {
    seekVideoToPlayhead();
    if (resumeAfterScrub.current) play();
    resumeAfterScrub.current = false;
  }, [seekVideoToPlayhead, play]);

  const videoEvents = useMemo(() => {
    const stopped = (): void => {
      setPlaying(false);
      setWaiting(false);
      mixer.current?.pause();
    };
    return {
      onPlay: () => setPlaying(true),
      onPause: stopped,
      onEnded: stopped,
      onWaiting: () => mixer.current?.pause(),
      onPlaying: (e: VideoEvent) => mixer.current?.play(e.currentTarget.currentTime),
      onSeeked: (e: VideoEvent) => {
        const t = pendingSeek.current;
        if (t !== null) {
          pendingSeek.current = null;
          e.currentTarget.currentTime = t;
        } else {
          dragPicture?.current?.videoSeeked();
        }
      },
    };
  }, [mixer, dragPicture]);

  // One loop drives the playhead and A/V sync, then hands the frame on.
  useEffect(() => {
    let raf = 0;
    let prev = performance.now();
    let steer = 0;
    const frame = (now: number): void => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - prev) / 1000);
      prev = now;
      const v = video.current;
      const m = mixer.current;
      if (v && !v.paused && !v.seeking && pendingSeek.current === null) {
        const t = v.currentTime;
        const end = selection.current.end;
        if (time.current < end - 0.001 && t >= end) {
          pause();
          seekTo(end);
        } else {
          time.current = t;
          onTime(t);
          if (m && !m.ready(t)) {
            // The audio here is not loaded yet. Hold the picture for it at rate
            // zero, which stops it without making it count as paused.
            if (v.playbackRate !== 0) {
              v.playbackRate = 0;
              setWaiting(true);
            }
            if (m.playing) m.pause();
            if (awaited.current !== t) {
              awaited.current = t;
              m.cue(t, true);
            }
          } else if (v.playbackRate === 0) {
            awaited.current = null;
            v.playbackRate = 1;
            setWaiting(false);
            steer = 0;
            // A video that is itself stalled starts the mixer from its own event.
            if (v.readyState >= 3) m?.play(t);
          } else if (m?.playing && v.readyState >= 3) {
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
      onFrame(dt, now);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [video, mixer, selection, pause, seekTo, onTime, onFrame]);

  return { playing, waiting, time, seekTo, dragTo, holdForScrub, dragEnd, pause, toggle, playFromStart, videoEvents };
}
