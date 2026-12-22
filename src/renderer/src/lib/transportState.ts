import type { Trim } from "@shared/types";

// Playback of the picture and the mixer as one transport. See useTransport.ts,
// which drives the video, the mixer and the drag picture as this decides.
//
// Nothing here changes anything or touches the page: `reduce` takes what is
// known, what happened and what is seen, and returns what is known now and
// what to do.
//
// Either side can keep the other waiting. When the video stalls, its events
// pause the mixer. When the audio at the playhead is not loaded yet, as after
// a far jump in a streamed recording, the picture is held until it is.

/**
 * What the transport sees of the things it drives, at the moment something
 * happens. It comes with every event, because the video and the mixer also
 * change by themselves.
 */
export interface Seen {
  video: {
    paused: boolean;
    seeking: boolean;
    /** Where the video is, in seconds. */
    time: number;
    rate: number;
    /** The video element's `readyState`: 1 once it can seek, 3 once it can play on from where it is. */
    readyState: number;
  };
  /** Null when the video plays its own sound: in the clip player, and when there is no mixer. */
  audio: {
    playing: boolean;
    /** The audio at the video's time is loaded and can play. */
    ready: boolean;
    /** The clip time coming out of the speakers, in seconds. */
    heard: number;
    /** How far ahead of the speakers the mixer's clock runs, in seconds. */
    latency: number;
  } | null;
  /** The drag picture can show a drag's frames, so the video need not seek during one. */
  pictureOn: boolean;
  /** The selection and the clip's length, in seconds. The length is 0 until it is known. */
  selection: Trim & { duration: number };
}

export interface State {
  /** Where the playhead is, in seconds. */
  time: number;
  /** The video says it is playing. */
  playing: boolean;
  /** Where the video is to seek next, once the seek it is making is over. Seeks are never queued: only the newest is kept. */
  pendingSeek: number | null;
  /** The playhead has been dragged away from the video, which has yet to seek to it. */
  videoBehind: boolean;
  /** The picture is being held for audio that is not loaded yet. `cuedAt` is where that audio was asked for. */
  hold: { cuedAt: number } | null;
  /** Which way the picture is being steered onto the audio's clock: slower, not at all, or faster. */
  steer: -1 | 0 | 1;
  /** Playback was held for a drag of the playhead, and picks up again when the drag ends. */
  resumeAfterScrub: boolean;
}

export const IDLE: State = {
  time: 0,
  playing: false,
  pendingSeek: null,
  videoBehind: false,
  hold: null,
  steer: 0,
  resumeAfterScrub: false,
};

/** Playing, but the picture is being held until the audio there has loaded. */
export const isWaiting = (state: State): boolean => state.hold !== null;

export type Event =
  /** Move the playhead to `to`, in seconds. */
  | { type: "seek"; to: number }
  /** Move the playhead as part of a drag. The picture follows as well as it can. */
  | { type: "drag"; to: number }
  | { type: "play" }
  | { type: "pause" }
  | { type: "toggle" }
  /** Play from the start of the selection, wherever the playhead is and whether or not it is playing. */
  | { type: "playFromStart" }
  /** Hold playback until `dragEnd`. For a drag of the playhead, which playback would pull away from the pointer. */
  | { type: "scrubStart" }
  /** The drag is over. */
  | { type: "dragEnd" }
  // What the video element reports.
  | { type: "videoPlay" }
  /** It has paused, or played to its end. */
  | { type: "videoStopped" }
  /** It has run out of picture to play, and waits for more. */
  | { type: "videoWaiting" }
  /** It plays on, after starting or after waiting. */
  | { type: "videoPlaying" }
  | { type: "videoSeeked" }
  /** An animation frame has come. */
  | { type: "frame" };

export type Effect =
  | { type: "seekVideo"; time: number }
  | { type: "playVideo" }
  | { type: "pauseVideo" }
  /** Set the video's playback rate. Zero stops the picture without making it count as paused. */
  | { type: "setRate"; rate: number }
  | { type: "playAudio"; time: number }
  | { type: "pauseAudio" }
  | { type: "seekAudio"; time: number }
  /** Tell the paused mixer where playback will pick up, so that it gets the audio there. At once, if `urgent`. */
  | { type: "cueAudio"; time: number; urgent: boolean }
  /** Have the drag picture show the frame at `time`. */
  | { type: "showPicture"; time: number }
  /** The drag is over for the drag picture. */
  | { type: "endPicture" }
  /** Tell the drag picture that the video has sought to where it was last told to. */
  | { type: "pictureSeeked" }
  /** The playhead has moved. */
  | { type: "showTime"; time: number };

export interface Outcome {
  state: State;
  effects: Effect[];
}

const unchanged = (state: State): Outcome => ({ state, effects: [] });

/** Sitting this close to the out point, or to the very end, Play means "play the selection again". In seconds. */
const AT_END = 0.05;
/** The picture is this far off the audio, in seconds, before it is steered back. */
const STEER_FROM = 0.03;
/** Steering lets go once the picture is back within this of the audio. */
const STEER_UNTIL = 0.006;
/** Further off than this, the audio jumps to the picture instead. */
const RESYNC_FROM = 0.2;
/** How much faster or slower the picture plays while it is steered. */
const STEER_RATE = 0.03;
/** The `readyState` from which the video can seek. */
const CAN_SEEK = 1;
/** The `readyState` from which the video can play on from where it is. */
const CAN_PLAY = 3;

/**
 * Which way to steer the picture, given which way it is steered now and how
 * far it is ahead of the audio, in seconds. `resync` means it is too far off
 * to steer, and the audio has to jump to it.
 *
 * The audio's clock is the one to go by. The picture is steered onto it with a
 * small change of rate, begun only when it has wandered and ended once it is
 * back: a change of rate is not free, so there must be few of them.
 */
export function steerAfter(steer: State["steer"], drift: number): { steer: State["steer"]; resync: boolean } {
  if (Math.abs(drift) > RESYNC_FROM) return { steer: 0, resync: true };
  if (steer === 0) return { steer: Math.abs(drift) > STEER_FROM ? (drift > 0 ? -1 : 1) : 0, resync: false };
  // It is back once it has all but closed the gap from the side it was on.
  return { steer: drift * steer > -STEER_UNTIL ? 0 : steer, resync: false };
}

/** What will be seen once `effect` has been carried out, as far as that can be told. */
function seenAfter(seen: Seen, effect: Effect): Seen {
  const { video, audio } = seen;
  switch (effect.type) {
    case "seekVideo":
      return video.readyState >= CAN_SEEK ? { ...seen, video: { ...video, seeking: true, time: effect.time } } : seen;
    case "playVideo":
      return { ...seen, video: { ...video, paused: false } };
    case "pauseVideo":
      return { ...seen, video: { ...video, paused: true } };
    case "setRate":
      return { ...seen, video: { ...video, rate: effect.rate } };
    case "playAudio":
      return audio ? { ...seen, audio: { ...audio, playing: true } } : seen;
    case "pauseAudio":
      return audio ? { ...seen, audio: { ...audio, playing: false } } : seen;
    case "seekAudio":
    case "cueAudio":
    case "showPicture":
    case "endPicture":
    case "pictureSeeked":
    case "showTime":
      return seen;
  }
}

/** `first`, and then what `next` makes of it. `next` is given what will be seen once `first` has been done. */
function andThen(seen: Seen, first: Outcome, next: (state: State, seen: Seen) => Outcome): Outcome {
  const second = next(first.state, first.effects.reduce(seenAfter, seen));
  return { state: second.state, effects: [...first.effects, ...second.effects] };
}

/** Moves the playhead to `target`, and brings the picture and the audio there. */
function move(state: State, target: number, dragging: boolean, seen: Seen): Outcome {
  const { duration } = seen.selection;
  // Until the clip's length is known there is nowhere to move to.
  if (!(duration > 0)) return unchanged(state);
  const time = Math.min(duration, Math.max(0, target));
  // During a drag the video stays where it is, if the drag picture can show the frames instead.
  const pictureShowsIt = dragging && seen.pictureOn;
  // While the video is making a seek, only the newest place to seek next is kept.
  const waits = !pictureShowsIt && seen.video.seeking;
  const picture: Effect[] = pictureShowsIt ? [{ type: "showPicture", time }] : dragging ? [] : [{ type: "endPicture" }];
  const video: Effect[] = pictureShowsIt || waits ? [] : [{ type: "seekVideo", time }];
  const audio: Effect[] = !seen.audio
    ? []
    : seen.audio.playing
      ? [{ type: "seekAudio", time }]
      : [{ type: "cueAudio", time, urgent: !seen.video.paused }];
  return {
    state: { ...state, time, videoBehind: pictureShowsIt, pendingSeek: waits ? time : null },
    effects: [...picture, ...video, ...audio, { type: "showTime", time }],
  };
}

/** Brings the video to the playhead, if a drag has left it somewhere else. */
const catchUp = (state: State, seen: Seen): Outcome =>
  state.videoBehind ? move(state, state.time, false, seen) : unchanged(state);

function pause(state: State, seen: Seen): Outcome {
  return {
    state: { ...state, hold: null },
    effects: [
      { type: "pauseVideo" },
      // A picture held for audio is let go, so that it is not still held at the next play.
      ...(seen.video.rate === 0 ? [{ type: "setRate", rate: 1 } as const] : []),
      ...(seen.audio ? [{ type: "pauseAudio" } as const] : []),
    ],
  };
}

function play(state: State, seen: Seen): Outcome {
  const { start, end, duration } = seen.selection;
  if (!(duration > 0)) return unchanged(state);
  const playAgain = Math.abs(state.time - end) < AT_END || state.time >= duration - AT_END;
  const placed = playAgain ? move(state, start, false, seen) : catchUp(state, seen);
  return { state: placed.state, effects: [...placed.effects, { type: "playVideo" }] };
}

/** An animation frame while the video plays: follows it, and keeps the picture and the audio together. */
function follow(state: State, seen: Seen): Outcome {
  const { video, audio } = seen;
  const time = video.time;
  const { end } = seen.selection;
  // Playback that crosses the out point stops on it. Playback that began past it carries on.
  if (state.time < end - 0.001 && time >= end) {
    return andThen(seen, pause(state, seen), (paused, then) => move(paused, end, false, then));
  }

  const shown: Effect = { type: "showTime", time };
  if (audio && !audio.ready) {
    // The audio here is not loaded yet. The picture is held for it at rate zero.
    const cued = state.hold?.cuedAt === time;
    return {
      state: { ...state, time, hold: cued ? state.hold : { cuedAt: time } },
      effects: [
        shown,
        ...(video.rate !== 0 ? [{ type: "setRate", rate: 0 } as const] : []),
        ...(audio.playing ? [{ type: "pauseAudio" } as const] : []),
        ...(cued ? [] : [{ type: "cueAudio", time, urgent: true } as const]),
      ],
    };
  }
  if (state.hold || video.rate === 0) {
    // The audio has come. A video that is itself stalled starts the mixer from its own event.
    return {
      state: { ...state, time, hold: null, steer: 0 },
      effects: [
        shown,
        { type: "setRate", rate: 1 },
        ...(audio && video.readyState >= CAN_PLAY ? [{ type: "playAudio", time } as const] : []),
      ],
    };
  }
  if (!audio?.playing || video.readyState < CAN_PLAY) return { state: { ...state, time }, effects: [shown] };

  const { steer, resync } = steerAfter(state.steer, time - audio.heard);
  const rate = 1 + steer * STEER_RATE;
  return {
    state: { ...state, time, steer },
    effects: [
      shown,
      ...(resync ? [{ type: "seekAudio", time: time + audio.latency } as const] : []),
      ...(video.rate !== rate ? [{ type: "setRate", rate } as const] : []),
    ],
  };
}

/** What is known after `event`, given what is `seen` as it happens, and what has to be done about it. */
export function reduce(state: State, event: Event, seen: Seen): Outcome {
  switch (event.type) {
    case "seek":
      return move(state, event.to, false, seen);
    case "drag":
      return move(state, event.to, true, seen);
    case "play":
      return play(state, seen);
    case "pause":
      return pause(state, seen);
    case "toggle":
      return seen.video.paused ? play(state, seen) : pause(state, seen);
    case "playFromStart": {
      const { start, duration } = seen.selection;
      if (!(duration > 0)) return unchanged(state);
      const placed = move(state, start, false, seen);
      return { state: placed.state, effects: [...placed.effects, { type: "playVideo" }] };
    }
    case "scrubStart":
      return pause({ ...state, resumeAfterScrub: !seen.video.paused }, seen);
    case "dragEnd": {
      const landed = catchUp({ ...state, resumeAfterScrub: false }, seen);
      return state.resumeAfterScrub ? andThen(seen, landed, play) : landed;
    }
    case "videoPlay":
      return { state: { ...state, playing: true }, effects: [] };
    case "videoStopped":
      return {
        state: { ...state, playing: false, hold: null },
        effects: [
          ...(state.hold && seen.video.rate === 0 ? [{ type: "setRate", rate: 1 } as const] : []),
          ...(seen.audio ? [{ type: "pauseAudio" } as const] : []),
        ],
      };
    case "videoWaiting":
      return { state, effects: seen.audio ? [{ type: "pauseAudio" }] : [] };
    case "videoPlaying":
      return { state, effects: seen.audio ? [{ type: "playAudio", time: seen.video.time }] : [] };
    case "videoSeeked":
      return state.pendingSeek === null
        ? { state, effects: [{ type: "pictureSeeked" }] }
        : { state: { ...state, pendingSeek: null }, effects: [{ type: "seekVideo", time: state.pendingSeek }] };
    case "frame":
      // A video that is paused or seeking is not followed, and neither is one with somewhere still to seek.
      return seen.video.paused || seen.video.seeking || state.pendingSeek !== null
        ? unchanged(state)
        : follow(state, seen);
  }
}
