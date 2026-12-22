import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { Trim } from "@shared/types";
import type { DragPicture } from "../../lib/dragPicture";
import type { Mixer } from "../../lib/mixer";
import { IDLE, isWaiting, reduce, type Effect, type Event, type Seen } from "../../lib/transportState";

interface Options {
  video: RefObject<HTMLVideoElement | null>;
  /** Plays the sound, in step with the picture. Left out where the video plays its own. */
  mixer?: RefObject<Mixer | null>;
  /** Shows the picture during a drag, so that the video does not have to seek until it ends. */
  dragPicture?: RefObject<DragPicture | null>;
  /** The selection and the clip's length, read as playback runs. */
  selection: RefObject<Trim & { duration: number }>;
  /** The playhead moved. Called from the animation loop, so it must not go through React state. */
  onTime: (time: number) => void;
  /** Called once per animation frame, after the transport has been brought up to date. */
  onFrame?: (dt: number, now: number) => void;
}

export interface Transport {
  playing: boolean;
  /** Playing, but the picture is being held until the audio there has loaded. */
  waiting: boolean;
  /** Where the playhead is, in seconds. */
  timeNow: () => number;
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
    onPlaying: () => void;
    onSeeked: () => void;
  };
}

/**
 * Playback of the picture and the mixer as one transport. transportState.ts
 * decides what every event does. This only says what it sees and does what is
 * decided.
 *
 * The playhead is pushed out through `onTime` and each frame through `onFrame`:
 * neither may wait on React. Both have to keep their identity between renders,
 * because the one animation loop is built around them.
 */
export function useTransport({ video, mixer, dragPicture, selection, onTime, onFrame }: Options): Transport {
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(false);
  /** The one thing here that changes, and only `dispatch` changes it. */
  const known = useRef(IDLE);

  const dispatch = useCallback(
    (event: Event): void => {
      const v = video.current;
      if (!v) return;
      const m = mixer?.current;
      const picture = dragPicture?.current;
      const seen: Seen = {
        video: {
          paused: v.paused,
          seeking: v.seeking,
          time: v.currentTime,
          rate: v.playbackRate,
          readyState: v.readyState,
        },
        audio: m
          ? { playing: m.playing, ready: m.ready(v.currentTime), heard: m.heardTime(), latency: m.latency }
          : null,
        pictureOn: picture?.canShow() ?? false,
        selection: selection.current,
      };

      const perform = (effect: Effect): void => {
        switch (effect.type) {
          case "seekVideo":
            v.currentTime = effect.time;
            return;
          case "playVideo":
            void v.play().catch(() => undefined);
            return;
          case "pauseVideo":
            v.pause();
            return;
          case "setRate":
            v.playbackRate = effect.rate;
            return;
          case "playAudio":
            m?.play(effect.time);
            return;
          case "pauseAudio":
            m?.pause();
            return;
          case "seekAudio":
            m?.seek(effect.time);
            return;
          case "cueAudio":
            m?.cue(effect.time, effect.urgent);
            return;
          case "showPicture":
            picture?.showAt(effect.time);
            return;
          case "endPicture":
            picture?.endDrag();
            return;
          case "pictureSeeked":
            picture?.videoSeeked();
            return;
          case "showTime":
            onTime(effect.time);
        }
      };

      const before = known.current;
      const outcome = reduce(before, event, seen);
      known.current = outcome.state;
      outcome.effects.forEach(perform);
      if (outcome.state.playing !== before.playing) setPlaying(outcome.state.playing);
      if (isWaiting(outcome.state) !== isWaiting(before)) setWaiting(isWaiting(outcome.state));
    },
    [video, mixer, dragPicture, selection, onTime],
  );

  const actions = useMemo(
    () => ({
      timeNow: () => known.current.time,
      seekTo: (to: number) => dispatch({ type: "seek", to }),
      dragTo: (to: number) => dispatch({ type: "drag", to }),
      pause: () => dispatch({ type: "pause" }),
      toggle: () => dispatch({ type: "toggle" }),
      playFromStart: () => dispatch({ type: "playFromStart" }),
      holdForScrub: () => dispatch({ type: "scrubStart" }),
      dragEnd: () => dispatch({ type: "dragEnd" }),
      videoEvents: {
        onPlay: () => dispatch({ type: "videoPlay" }),
        onPause: () => dispatch({ type: "videoStopped" }),
        onEnded: () => dispatch({ type: "videoStopped" }),
        onWaiting: () => dispatch({ type: "videoWaiting" }),
        onPlaying: () => dispatch({ type: "videoPlaying" }),
        onSeeked: () => dispatch({ type: "videoSeeked" }),
      },
    }),
    [dispatch],
  );

  // One loop follows the video, then hands the frame on.
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const frame = (now: number): void => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      dispatch({ type: "frame" });
      onFrame?.(dt, now);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [dispatch, onFrame]);

  return { playing, waiting, ...actions };
}
