import type { FromDragWorker, ToDragWorker } from "./dragWorkerState";

// What the page does about a drag's picture. See dragPicture.ts, which does it.
//
// Nothing here changes anything or touches the page: `reduce` takes what is
// known and what happened, and returns what is known now and what to do.

/** The most room a picture has, in device pixels. */
export interface Size {
  maxWidth: number;
  maxHeight: number;
}

export type State =
  /** The worker is still opening the recording, or cannot show it. The video seeks, as it always did. */
  | { phase: "off" }
  /** No drag is on, and the canvas is hidden. `lastDragId` is 0 before the first drag. */
  | { phase: "idle"; lastDragId: number }
  /** The canvas shows the drag's pictures as they arrive, and the video stays where it was. */
  | { phase: "dragging"; dragId: number; size: Size }
  /** The drag is over. Its last picture stays up until the video has painted the frame at the playhead. */
  | { phase: "handingOver"; dragId: number };

export const OFF: State = { phase: "off" };

/** The worker's messages come in as they are. */
export type Event =
  | FromDragWorker
  /** The playhead was dragged to `time`, in seconds. `size` is the room the video has. */
  | { type: "showAt"; time: number; size: Size }
  | { type: "endDrag" }
  /** The video has sought to where it was last told to. */
  | { type: "videoSeeked" }
  /** The video has painted the frame it sought, after the drag `dragId`. */
  | { type: "videoPainted"; dragId: number };

export type Effect =
  | { type: "post"; message: ToDragWorker }
  /** Put the picture on the canvas, and show the canvas. */
  | { type: "draw"; bitmap: ImageBitmap }
  /** The picture is not wanted. Let go of it. */
  | { type: "discard"; bitmap: ImageBitmap }
  | { type: "hideCanvas" }
  /** Report `videoPainted` for this drag once the video has painted the frame it sought. */
  | { type: "awaitVideoPaint"; dragId: number }
  /** Have the worker get the slow first use of the GPU over with, at a moment when a late frame does not show. */
  | { type: "warmUp" };

export interface Outcome {
  state: State;
  effects: Effect[];
}

const unchanged = (state: State): Outcome => ({ state, effects: [] });

/** What is known after `event`, and what has to be done about it. */
export function reduce(state: State, event: Event): Outcome {
  switch (event.type) {
    case "ready":
      return state.phase === "off"
        ? { state: { phase: "idle", lastDragId: 0 }, effects: [{ type: "warmUp" }] }
        : unchanged(state);
    case "failed":
      return { state: OFF, effects: [{ type: "hideCanvas" }] };
    case "showAt": {
      if (state.phase === "off") return unchanged(state);
      // The first one after a drag has ended begins another.
      const dragging: State =
        state.phase === "dragging"
          ? state
          : {
              phase: "dragging",
              dragId: (state.phase === "idle" ? state.lastDragId : state.dragId) + 1,
              size: event.size,
            };
      const show: ToDragWorker = { type: "show", dragId: dragging.dragId, time: event.time, ...dragging.size };
      return { state: dragging, effects: [{ type: "post", message: show }] };
    }
    case "endDrag":
      return state.phase === "dragging"
        ? {
            state: { phase: "handingOver", dragId: state.dragId },
            effects: [{ type: "post", message: { type: "endDrag" } }],
          }
        : unchanged(state);
    case "picture": {
      // A picture can arrive after its drag has ended.
      const wanted = state.phase === "dragging" && state.dragId === event.dragId;
      return { state, effects: [{ type: wanted ? "draw" : "discard", bitmap: event.bitmap }] };
    }
    case "videoSeeked":
      // During a drag the video is not at the playhead, whatever seek it has just finished.
      return state.phase === "handingOver"
        ? { state, effects: [{ type: "awaitVideoPaint", dragId: state.dragId }] }
        : unchanged(state);
    case "videoPainted":
      // Another drag may have begun by now, and the canvas is its picture.
      return state.phase === "handingOver" && state.dragId === event.dragId
        ? { state: { phase: "idle", lastDragId: state.dragId }, effects: [{ type: "hideCanvas" }] }
        : unchanged(state);
  }
}
