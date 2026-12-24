import { DEHUM } from "@shared/dehum";
import { SAMPLE_RATE } from "@shared/mix";

// How a recording's audio is brought in for the preview. See mixer.ts, which
// does the reading and the handing over to the worklet.
//
// Nothing here changes anything or touches the page: `reduce` takes what is
// known and what happened, and returns what is known now and what to do.
//
// A track's audio comes two ways. A recording that fits in memory is decoded
// into it whole, from the start. A stream brings the audio around the playhead,
// about 46 MB a track. It is all a recording that does not fit in memory ever
// has. One that fits uses a stream only until its whole tracks have come in, so
// that sound never waits on them.
//
// Places and lengths are in frames of audio, counted from the start of the
// recording. Times are in ms, as `performance.now()` gives them.

/** Interleaved stereo float32. */
export const BYTES_PER_FRAME = 8;
/**
 * Decoded audio is held in memory, one buffer per track. Chromium refuses any
 * single buffer of 2 GiB or more, so a longer track is streamed instead.
 */
const MAX_TRACK_BYTES = 2e9;
/**
 * The share of the machine's memory all the tracks together may take, so a
 * preview never pushes it into paging. A recording that needs more is streamed too.
 */
const MEMORY_SHARE = 0.5;
/**
 * How much of the memory that is free when a recording opens must stay free
 * once its tracks are in. A recording that would leave less is streamed as
 * well, which is what keeps a small or busy machine out of trouble.
 */
const FREE_HEADROOM_BYTES = 2e9;

/** How far past the playhead a stream is read before it is held back. */
const AHEAD_FRAMES = 60 * SAMPLE_RATE;
/** How much audio is kept behind the playhead, so that skipping back needs no new stream. */
const BEHIND_FRAMES = 60 * SAMPLE_RATE;
/** A new stream starts this far before the playhead, for the same reason. */
const LEAD_IN_SECONDS = 5;
/**
 * A jump that lands this close past the audio received is left to the stream,
 * which gets there sooner than a new one would. It has to be longer than the
 * lead-in, or a stream that has only just started would look out of reach.
 */
const REACH_FRAMES = (LEAD_IN_SECONDS + 5) * SAMPLE_RATE;
/**
 * The least time between new streams, in ms, because each one starts a decoder
 * per track. While paused it is also how long the playhead must rest before a
 * stream follows it, since a scrub passes through many places it will not stay.
 */
const RESTREAM_MS = 250;
/**
 * A jump that lands this close past the whole tracks' decode is left to it. The
 * decode covers a minute of audio in about the time a new stream takes to bring
 * its first, so within a minute it gets there sooner.
 */
const WHOLE_REACH_FRAMES = 60 * SAMPLE_RATE;
/** A recording is ready to play somewhere once every track has this much audio from there on. */
const READY_FRAMES = SAMPLE_RATE / 2;
/**
 * A track's filter is run over this much audio before the playhead wherever
 * playback lands, as it is in an export. So a stream has the audio somewhere
 * only if it has this much before it as well.
 */
const RUN_UP_FRAMES = DEHUM.lead;

/**
 * Whether a recording's tracks can all be held in memory whole. `frames` is
 * the length of one track, and `memoryBytes` and `freeBytes` are the machine's
 * memory and how much of it is free now.
 */
export function fitsInMemory(frames: number, tracks: number, memoryBytes: number, freeBytes: number): boolean {
  const trackBytes = frames * BYTES_PER_FRAME;
  const allBytes = trackBytes * tracks;
  return (
    trackBytes <= MAX_TRACK_BYTES &&
    allBytes <= memoryBytes * MEMORY_SHARE &&
    allBytes <= freeBytes - FREE_HEADROOM_BYTES
  );
}

/** The audio being streamed around the playhead. */
export interface Stream {
  /** Which run of decoders this is, counted from 1. It is 0 until the first has been started. */
  run: number;
  /** Where the run's decoders began. */
  start: number;
  /** The worklet may have let go of everything before this. Past every frame while nothing has been streamed. */
  kept: number;
  /** How much has been handed to the worklet since `start`, per track. Infinity once the track's decoder has no more to give. */
  fed: readonly number[];
  /** When the run was started. */
  startedAt: number;
  /**
   * The length of the block each track's decoder has ready and is being kept
   * from handing over, because it is far enough ahead of the playhead. Null for
   * a track whose decoder is not held back.
   */
  held: readonly (number | null)[];
  /** The wait for a new run to start, while one is on. A wait that ends under another number is ignored. */
  wait: number | null;
}

/** Everything known about how far a recording's audio has come in. */
export interface State {
  /** The recording fits in memory, and its tracks are being decoded into it whole, or have been. */
  whole: boolean;
  /** How much of each track its whole decode has read. Infinity once that decode is over, whether or not it got to the end. */
  filled: readonly number[];
  /** Null once the whole tracks are in. There for good when the recording does not fit in memory. */
  stream: Stream | null;
  /** How many waits have been started, which numbers the next. */
  waits: number;
}

/** What is known as a recording with this many tracks opens. Nothing has been read or streamed yet. */
export function opening(tracks: number, whole: boolean): State {
  const each = <T>(value: T): T[] => Array.from({ length: tracks }, () => value);
  return {
    whole,
    filled: each(0),
    stream: { run: 0, start: 0, kept: Infinity, fed: each(0), startedAt: 0, held: each(null), wait: null },
    waits: 0,
  };
}

/** The recording does not fit in memory, so its audio is streamed for as long as it is open. */
export const isStreamed = (state: State): boolean => state.stream !== null && !state.whole;

/** Whether the stream still has the audio at `frame` and the run-up to it. Nothing comes before the start of the recording. */
const keeps = (stream: Stream, frame: number): boolean => Math.max(0, frame - RUN_UP_FRAMES) >= stream.kept;

/**
 * Whether the audio at `frame` is loaded and can play. A recording that is in
 * memory always says yes. One that is streamed, or still coming in, says no
 * just after a jump to somewhere it has no audio for yet, or if the disk falls
 * behind, and the picture should wait for it.
 */
export function isReady(state: State, frame: number): boolean {
  const { stream } = state;
  if (!stream) return true;
  const need = frame + READY_FRAMES;
  const streaming = keeps(stream, frame);
  // Each track plays from whichever of the two has it.
  return stream.fed.every(
    (fed, track) => (streaming && stream.start + fed >= need) || (state.whole && (state.filled[track] ?? 0) >= need),
  );
}

/** Whether the audio at the playhead is held already, or will be sooner than a new stream could bring it. */
function inReach(state: State, stream: Stream, playhead: number): boolean {
  // Each is as far along as its slowest track. A finished track holds nothing back.
  if (keeps(stream, playhead) && playhead <= stream.start + Math.min(...stream.fed) + REACH_FRAMES) return true;
  return state.whole && playhead <= Math.min(...state.filled) + WHOLE_REACH_FRAMES;
}

export type Event =
  /**
   * The playhead has jumped to `playhead`. When playback is waiting on the
   * audio there (`urgent`), a stream that is needed starts as soon as it may.
   */
  | { type: "moved"; playhead: number; urgent: boolean; now: number }
  /** The playhead has moved on to `playhead`, as it does while playing. */
  | { type: "playedTo"; playhead: number }
  /** A wait is over. */
  | { type: "waited"; wait: number; playhead: number; now: number }
  /** A track's whole decode has read up to `frames`. */
  | { type: "wholeRead"; track: number; frames: number }
  /** A track's whole decode is over, whether it reached the end or could not be decoded. */
  | { type: "wholeOver"; track: number }
  /** A stream's decoder has a block of `frames` ready for its track. It reads no further until the block is taken. */
  | { type: "block"; run: number; track: number; frames: number; playhead: number }
  /** A stream's decoder has no more to give. */
  | { type: "streamOver"; run: number; track: number };

export type Effect =
  /**
   * Stop the decoders that are streaming, have the worklet forget every
   * streamed block, and start a decoder for each track `seconds` into the
   * recording, as the run `run`.
   */
  | { type: "restream"; run: number; seconds: number }
  /**
   * Take the block the track's decoder has ready and hand it to the worklet as
   * the audio from `frame` on. The worklet may let go of the track's blocks
   * that end at or before `drop`. The decoder then reads on.
   */
  | { type: "feed"; track: number; frame: number; drop: number }
  /** Report `waited` with this number in `ms`. */
  | { type: "wait"; wait: number; ms: number }
  /**
   * The whole tracks are in. Stop the decoders that are streaming, and have the
   * worklet forget the streamed blocks once no track is playing from one.
   */
  | { type: "endStream" };

export interface Outcome {
  state: State;
  effects: Effect[];
}

const unchanged = (state: State): Outcome => ({ state, effects: [] });

const withAt = <T>(list: readonly T[], at: number, value: T): T[] => list.map((old, i) => (i === at ? value : old));

/** Hands over every block that is held back and no longer too far ahead of the playhead. */
function feedHeld(stream: Stream, playhead: number): { stream: Stream; effects: Effect[] } {
  const drop = playhead - BEHIND_FRAMES;
  const due = stream.held.map((frames, track) => {
    const fed = stream.fed[track] ?? 0;
    return frames !== null && stream.start + fed - playhead <= AHEAD_FRAMES ? { track, frames, fed } : null;
  });
  const feeds = due.filter((d) => d !== null);
  if (feeds.length === 0) return { stream, effects: [] };
  return {
    stream: {
      ...stream,
      kept: Math.max(stream.kept, drop),
      fed: stream.fed.map((fed, track) => fed + (due[track]?.frames ?? 0)),
      held: stream.held.map((frames, track) => (due[track] ? null : frames)),
    },
    effects: feeds.map(({ track, fed }) => ({ type: "feed", track, frame: stream.start + fed, drop })),
  };
}

/** What is known after `event`, and what has to be done about it. */
export function reduce(state: State, event: Event): Outcome {
  const { stream } = state;
  switch (event.type) {
    case "moved": {
      if (!stream) return unchanged(state);
      if (inReach(state, stream, event.playhead)) {
        // A decoder held back behind the old playhead may now have room. A stream that was to follow is not needed.
        const fed = feedHeld({ ...stream, wait: null }, event.playhead);
        return { state: { ...state, stream: fed.stream }, effects: fed.effects };
      }
      const wait = state.waits + 1;
      const ms = event.urgent ? Math.max(0, stream.startedAt + RESTREAM_MS - event.now) : RESTREAM_MS;
      return { state: { ...state, waits: wait, stream: { ...stream, wait } }, effects: [{ type: "wait", wait, ms }] };
    }
    case "playedTo": {
      if (!stream) return unchanged(state);
      const fed = feedHeld(stream, event.playhead);
      return fed.stream === stream
        ? unchanged(state)
        : { state: { ...state, stream: fed.stream }, effects: fed.effects };
    }
    case "waited": {
      if (!stream || stream.wait !== event.wait) return unchanged(state);
      // From just before the playhead. The worklet plays silence there until the first blocks arrive, a moment later.
      const seconds = Math.max(0, Math.floor(event.playhead / SAMPLE_RATE) - LEAD_IN_SECONDS);
      const start = seconds * SAMPLE_RATE;
      const run = stream.run + 1;
      const restarted: Stream = {
        run,
        start,
        kept: start,
        fed: stream.fed.map(() => 0),
        startedAt: event.now,
        held: stream.held.map(() => null),
        wait: null,
      };
      return { state: { ...state, stream: restarted }, effects: [{ type: "restream", run, seconds }] };
    }
    case "wholeRead":
      return { state: { ...state, filled: withAt(state.filled, event.track, event.frames) }, effects: [] };
    case "wholeOver": {
      const filled = withAt(state.filled, event.track, Infinity);
      // Once every track's has ended, the recording is in memory and the stream that stood in for it is done with.
      const allIn = state.whole && filled.every((frames) => frames === Infinity);
      return allIn
        ? { state: { ...state, filled, stream: null }, effects: [{ type: "endStream" }] }
        : { state: { ...state, filled }, effects: [] };
    }
    case "block": {
      // A decoder of a run that has been stopped has nothing to hand over.
      if (!stream || stream.run !== event.run) return unchanged(state);
      const fed = feedHeld({ ...stream, held: withAt(stream.held, event.track, event.frames) }, event.playhead);
      return { state: { ...state, stream: fed.stream }, effects: fed.effects };
    }
    case "streamOver":
      return !stream || stream.run !== event.run
        ? unchanged(state)
        : { state: { ...state, stream: { ...stream, fed: withAt(stream.fed, event.track, Infinity) } }, effects: [] };
  }
}
