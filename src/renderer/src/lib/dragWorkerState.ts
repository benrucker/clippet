import type { FrameTable } from "./mp4";

// What the drag worker decodes, and in what order. See dragWorker.ts, which
// does the decoding.
//
// Nothing here changes anything or touches the browser: every function takes
// values and returns new ones, so that all of it can be tested.
//
// A key frame decodes by itself. Every other frame needs the frames before it,
// back to the nearest key frame. A group is a key frame and the frames up to
// the next one. Frames are numbered from 0 in the order they are shown. A group
// is numbered by its key frame's place in `keyFrames`.

export type ToDragWorker =
  | { type: "open"; url: string }
  /** Get the slow first use of the GPU over with. */
  | { type: "warmUp" }
  /** Send a picture of the frame at `time`, in seconds, no larger than this many device pixels. */
  | { type: "show"; dragId: number; time: number; maxWidth: number; maxHeight: number }
  | { type: "endDrag" };

export type FromDragWorker =
  | { type: "ready" }
  /** The recording cannot be read this way. The video has to seek instead. */
  | { type: "failed" }
  | { type: "picture"; dragId: number; bitmap: ImageBitmap };

export type ShowRequest = Extract<ToDragWorker, { type: "show" }>;

/** The place in `sorted` of the last value that is at most `x`, or 0. It looks between `low` and `high`. */
function lastAtMost(sorted: Float64Array | Uint32Array, x: number, low = 0, high = sorted.length - 1): number {
  if (low >= high) return low;
  const middle = (low + high + 1) >> 1;
  return sorted[middle]! <= x ? lastAtMost(sorted, x, middle, high) : lastAtMost(sorted, x, low, middle - 1);
}

/** The frame on screen at `time`, in seconds. */
export const frameAt = (table: FrameTable, time: number): number => lastAtMost(table.time, time);

/** The group that `frame` is in. */
export const groupOf = (table: FrameTable, frame: number): number => lastAtMost(table.keyFrames, frame);

/** A frame's time as the decoder counts it, in microseconds. */
export const timestampOf = (table: FrameTable, frame: number): number => Math.round((table.time[frame] ?? 0) * 1e6);

/** A stretch of the file, in bytes. */
export interface ByteRange {
  from: number;
  length: number;
}

const bytesOf = (table: FrameTable, frame: number): ByteRange => ({
  from: table.offset[frame] ?? 0,
  length: table.size[frame] ?? 0,
});

/** One picture to send: `frame`, which decodes from `keyFrame`, the first frame of `group`. */
export interface Step {
  request: ShowRequest;
  group: number;
  keyFrame: number;
  frame: number;
}

const isKeyFrameStep = (step: Step): boolean => step.frame === step.keyFrame;

/**
 * The bytes to fetch for a step. For a key frame that is the frame alone. For
 * any other it is the whole group, which the steps that follow in the group
 * decode from again.
 */
export function bytesToFetch(table: FrameTable, step: Step): ByteRange {
  const lastFrame = isKeyFrameStep(step) ? step.keyFrame : (table.keyFrames[step.group + 1] ?? table.time.length) - 1;
  const first = bytesOf(table, step.keyFrame);
  const last = bytesOf(table, lastFrame);
  return { from: first.from, length: last.from + last.length - first.from };
}

/** One frame as the decoder takes it. Its bytes start `at` bytes after the first byte of the group's key frame. */
export interface Chunk {
  type: "key" | "delta";
  /** In microseconds. */
  timestamp: number;
  at: number;
  length: number;
}

/** The frames a step decodes, in order: from its key frame up to its frame. */
export function chunksOf(table: FrameTable, step: Step): Chunk[] {
  const start = bytesOf(table, step.keyFrame).from;
  return Array.from({ length: step.frame - step.keyFrame + 1 }, (_, i): Chunk => {
    const frame = step.keyFrame + i;
    const { from, length } = bytesOf(table, frame);
    return { type: i === 0 ? "key" : "delta", timestamp: timestampOf(table, frame), at: from - start, length };
  });
}

/** How far a drag's pictures have got. `sentFrame` is the frame of the last one sent, or null before the first. */
export interface DragProgress {
  dragId: number;
  sentFrame: number | null;
}

/**
 * The next picture to send for the newest request, or null when its exact
 * frame has been sent already.
 *
 * The further into its group a frame is, the longer it takes to decode. So a
 * drag that has moved to another group gets that group's key frame first. The
 * exact frame follows if the drag is still in the group by then.
 */
export function nextStep(table: FrameTable, progress: DragProgress | null, wanted: ShowRequest | null): Step | null {
  if (!wanted) return null;
  const exactFrame = frameAt(table, wanted.time);
  const group = groupOf(table, exactFrame);
  const keyFrame = table.keyFrames[group] ?? 0;
  const step = { request: wanted, group, keyFrame };
  // A drag's first picture is the exact one. A click is a drag with no movement,
  // and it should not show another frame on the way.
  if (progress?.dragId !== wanted.dragId) return { ...step, frame: exactFrame };
  if (progress.sentFrame === exactFrame) return null;
  const sameGroup = progress.sentFrame !== null && groupOf(table, progress.sentFrame) === group;
  return { ...step, frame: sameGroup ? exactFrame : keyFrame };
}

/**
 * Whether a step under way is still worth finishing for the newest request.
 *
 * A key frame is, for as long as its drag lasts: it is quick, and a fast drag
 * would otherwise never show a picture. An exact frame is only while the drag
 * stays in its group.
 */
const stillServes = (table: FrameTable, step: Step, wanted: ShowRequest): boolean =>
  wanted.dragId === step.request.dragId &&
  (isKeyFrameStep(step) || groupOf(table, frameAt(table, wanted.time)) === step.group);

/** Everything the worker knows between one message and the next. */
export interface State {
  /** The newest request. Older ones are never gone back to. */
  wanted: ShowRequest | null;
  progress: DragProgress | null;
  /** The step under way. There is never more than one. */
  running: Step | null;
  /** The bytes of the last group fetched whole. */
  fetchedGroup: { group: number; data: Uint8Array } | null;
}

export const IDLE: State = { wanted: null, progress: null, running: null, fetchedGroup: null };

/** The page's requests come in as they are. */
export type Event =
  | Extract<ToDragWorker, { type: "show" | "endDrag" }>
  /** The step's picture was sent. `data` is the bytes it was decoded from. */
  | { type: "sent"; step: Step; data: Uint8Array };

export type Effect =
  /** Decode the step's frame and send its picture, then report `sent`. `data` is the group's bytes when they are at hand. */
  | { type: "run"; step: Step; data: Uint8Array | null }
  /** Stop the step, which is under way. It then sends nothing and reports nothing. */
  | { type: "abandon"; step: Step };

export interface Outcome {
  state: State;
  effects: Effect[];
}

/** Starts the next step, if there is one to do. Nothing may be under way. */
function startNext(table: FrameTable, state: State): Outcome {
  const step = nextStep(table, state.progress, state.wanted);
  if (!step) return { state, effects: [] };
  const { dragId } = step.request;
  const progress = state.progress?.dragId === dragId ? state.progress : { dragId, sentFrame: null };
  const data = state.fetchedGroup?.group === step.group ? state.fetchedGroup.data : null;
  return { state: { ...state, progress, running: step }, effects: [{ type: "run", step, data }] };
}

/** The group whose bytes are at hand once `step` has been decoded from `data`. */
function groupKeptAfter(state: State, step: Step, data: Uint8Array): State["fetchedGroup"] {
  // A key frame is fetched alone. Any other frame is fetched with its whole group.
  if (!isKeyFrameStep(step)) return { group: step.group, data };
  return state.fetchedGroup?.group === step.group ? state.fetchedGroup : null;
}

/** What the worker knows after `event`, and what it has to do about it. */
export function reduce(table: FrameTable, state: State, event: Event): Outcome {
  switch (event.type) {
    case "show": {
      const { running } = state;
      const wanted = event;
      if (!running) return startNext(table, { ...state, wanted });
      if (stillServes(table, running, wanted)) return { state: { ...state, wanted }, effects: [] };
      const next = startNext(table, { ...state, wanted, running: null });
      return { state: next.state, effects: [{ type: "abandon", step: running }, ...next.effects] };
    }
    case "endDrag":
      return {
        state: { ...state, wanted: null, running: null, fetchedGroup: null },
        effects: state.running ? [{ type: "abandon", step: state.running }] : [],
      };
    case "sent": {
      const { step } = event;
      // An abandoned step has nothing to report.
      if (step !== state.running) return { state, effects: [] };
      const progress = { dragId: step.request.dragId, sentFrame: step.frame };
      const fetchedGroup = groupKeptAfter(state, step, event.data);
      return startNext(table, { ...state, running: null, progress, fetchedGroup });
    }
  }
}
