import { mediaUrl } from "@shared/urls";
import { OFF, reduce, type Effect, type Event, type Size, type State } from "./dragPictureState";
import type { FromDragWorker, ToDragWorker } from "./dragWorkerState";

/**
 * The longest to wait, in ms, for the video to say it has painted the frame it
 * sought. It says nothing if it painted that frame before it was asked.
 */
const PAINT_WAIT_MS = 100;

/**
 * The picture during a drag on the timeline, of the playhead or of a handle.
 *
 * Every seek of the video keeps Chromium's GPU thread busy for tens of
 * milliseconds, and nothing in the window can paint until it is done. So during
 * a drag the video stays where it is. A worker decodes the frames instead, and
 * they are drawn on a canvas over the video. When the drag ends, the video
 * seeks once and the canvas goes away.
 *
 * dragPictureState.ts decides all of that. This file only does what it decides.
 */
export interface DragPicture {
  /**
   * Whether it can show a drag's frames. False while the worker is still
   * opening the recording, and for good if it cannot read it: the video then
   * has to seek instead.
   */
  canShow: () => boolean;
  /**
   * Shows the frame at `time`, in seconds, as soon as it is decoded. The first
   * call after a drag has ended begins another. Does nothing when it cannot show.
   */
  showAt: (time: number) => void;
  /** Stops decoding. The last picture stays up until the video has sought to the playhead. */
  endDrag: () => void;
  /** The video has finished a seek. After a drag, that takes the canvas away once the frame is painted. */
  videoSeeked: () => void;
  close: () => void;
}

/** Opens the recording at `path` for drags. `canvas` lies over `video`. */
export function openDragPicture(path: string, canvas: HTMLCanvasElement, video: HTMLVideoElement): DragPicture {
  const worker = new Worker(new URL("./dragWorker.ts", import.meta.url), { type: "module" });
  /** The one thing here that changes, and only `dispatch` changes it. */
  let state: State = OFF;

  function dispatch(event: Event): void {
    const outcome = reduce(state, event);
    state = outcome.state;
    outcome.effects.forEach(perform);
  }

  function post(message: ToDragWorker): void {
    // The linter takes this for a window's postMessage unless it has a second argument.
    worker.postMessage(message, []);
  }

  function perform(effect: Effect): void {
    switch (effect.type) {
      case "post":
        post(effect.message);
        return;
      case "draw": {
        const { bitmap } = effect;
        if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
        }
        canvas.getContext("bitmaprenderer")?.transferFromImageBitmap(bitmap);
        canvas.hidden = false;
        return;
      }
      case "discard":
        effect.bitmap.close();
        return;
      case "hideCanvas":
        canvas.hidden = true;
        // Lets go of the last picture.
        canvas.getContext("bitmaprenderer")?.transferFromImageBitmap(null);
        return;
      case "awaitVideoPaint": {
        const painted = (): void => dispatch({ type: "videoPainted", dragId: effect.dragId });
        video.requestVideoFrameCallback(painted);
        setTimeout(painted, PAINT_WAIT_MS);
        return;
      }
      case "warmUp": {
        // It holds up painting, so not in the middle of the page change that opens the recording.
        const pageChange = document.activeViewTransition?.finished ?? Promise.resolve();
        void pageChange.catch(() => {}).then(() => post({ type: "warmUp" }));
      }
    }
  }

  /** The room the video has, in device pixels. */
  const videoSize = (): Size => ({
    maxWidth: video.clientWidth * devicePixelRatio,
    maxHeight: video.clientHeight * devicePixelRatio,
  });

  worker.onmessage = ({ data }: MessageEvent<FromDragWorker>) => dispatch(data);
  worker.onerror = () => dispatch({ type: "failed" });
  post({ type: "open", url: mediaUrl(path) });

  return {
    canShow: () => state.phase !== "off",
    showAt(time) {
      // Measured once a drag, as measuring can make the page lay itself out.
      const size = state.phase === "dragging" ? state.size : videoSize();
      dispatch({ type: "showAt", time, size });
    },
    endDrag: () => dispatch({ type: "endDrag" }),
    videoSeeked: () => dispatch({ type: "videoSeeked" }),
    close() {
      // Turns it off for good, so that nothing still on its way can touch the canvas.
      dispatch({ type: "failed" });
      worker.terminate();
    },
  };
}
