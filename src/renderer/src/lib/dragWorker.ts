import {
  bytesToFetch,
  chunksOf,
  IDLE,
  reduce,
  timestampOf,
  type ByteRange,
  type Effect,
  type Event,
  type FromDragWorker,
  type Step,
  type ToDragWorker,
} from "./dragWorkerState";
import { readFrameTable, type FrameTable } from "./mp4";

// Decodes the frames shown during a drag on the timeline, for dragPicture.ts.
// dragWorkerState.ts decides which frames to decode. This file only does what
// it decides.
//
// It decodes in software on purpose. Chromium runs the hardware decoder on the
// one thread that also puts every frame of the window on screen, so decoding
// there holds the timeline up.

const post = (message: FromDragWorker, transfer: Transferable[] = []): void => {
  postMessage(message, { transfer });
};

/** The recording cannot be shown this way after all. The page goes back to seeking the video. */
function fail(error: unknown): void {
  console.warn("Drag pictures are off for this recording.", error);
  post({ type: "failed" });
  close();
}

async function fetchBytes(
  url: string,
  { from, length }: ByteRange,
  signal?: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>> {
  const res = await fetch(url, { headers: { Range: `bytes=${from}-${from + length - 1}` }, signal });
  if (!res.ok) throw new Error(`Reading the recording failed with ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length !== length) throw new Error("The recording ends before the bytes asked for");
  return bytes;
}

const decoderConfig = (table: FrameTable): VideoDecoderConfig => ({
  codec: table.codec,
  description: table.description,
  codedWidth: table.width,
  codedHeight: table.height,
  hardwareAcceleration: "prefer-software",
});

async function open(url: string): Promise<FrameTable> {
  const table = await readFrameTable((from, length) => fetchBytes(url, { from, length }));
  if (!table) throw new Error("The recording is not laid out the way ShadowPlay does it");
  const { supported } = await VideoDecoder.isConfigSupported(decoderConfig(table));
  if (!supported) throw new Error("No software decoder for the recording");
  return table;
}

/**
 * Decodes the step's frames from `data` and resolves with the last of them,
 * which the caller has to close. Rejects with an `AbortError` if `signal`
 * aborts first.
 *
 * Every call sets up a decoder of its own, which takes about a millisecond, so
 * that no decode can leave anything behind for the next.
 */
function decode(table: FrameTable, step: Step, data: Uint8Array, signal: AbortSignal): Promise<VideoFrame> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const stepTimestamp = timestampOf(table, step.frame);
    const decoder = new VideoDecoder({
      // Frames come out in order. The ones on the way to the step's frame are not shown.
      output: (frame) => {
        if (frame.timestamp === stepTimestamp) resolve(frame);
        else frame.close();
      },
      error: reject,
    });
    // Closing the decoder makes the flush below reject with an `AbortError`.
    const abandon = (): void => {
      if (decoder.state !== "closed") decoder.close();
    };
    signal.addEventListener("abort", abandon, { once: true });
    decoder.configure(decoderConfig(table));
    for (const { type, timestamp, at, length } of chunksOf(table, step)) {
      decoder.decode(new EncodedVideoChunk({ type, timestamp, data: data.subarray(at, at + length) }));
    }
    decoder.flush().then(() => {
      decoder.close();
      // The frame has come out by now, and this does nothing.
      reject(new Error("The decoder put out no frame for the step"));
    }, reject);
  });
}

const scaled = (frame: VideoFrame, width: number, height: number): Promise<ImageBitmap> =>
  createImageBitmap(frame, {
    resizeWidth: Math.max(1, Math.round(width)),
    resizeHeight: Math.max(1, Math.round(height)),
  });

/**
 * Does one step: sends the picture of its frame, scaled down to the size asked
 * for. Resolves with the bytes it decoded from, which are `groupData` when that
 * is given. Rejects with an `AbortError`, having sent nothing, if `signal`
 * aborts first.
 */
async function run(
  table: FrameTable,
  url: string,
  step: Step,
  groupData: Uint8Array | null,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const data = groupData ?? (await fetchBytes(url, bytesToFetch(table, step), signal));
  const frame = await decode(table, step, data, signal);
  try {
    const { dragId, maxWidth, maxHeight } = step.request;
    const scale = Math.min(1, maxWidth / table.width, maxHeight / table.height);
    const bitmap = await scaled(frame, table.width * scale, table.height * scale);
    if (signal.aborted) bitmap.close();
    signal.throwIfAborted();
    post({ type: "picture", dragId, bitmap }, [bitmap]);
  } finally {
    frame.close();
  }
  return data;
}

/**
 * Scales a small blank frame. The first frame a run of the app scales takes the
 * GPU thread about 50 ms, which would otherwise hold up the first drag.
 */
async function warmUp(): Promise<void> {
  const side = 64;
  const blank = new VideoFrame(new Uint8Array((side * side * 3) / 2), {
    format: "I420",
    codedWidth: side,
    codedHeight: side,
    timestamp: 0,
    colorSpace: { matrix: "bt709", primaries: "bt709", transfer: "bt709", fullRange: false },
  });
  try {
    // Any other size will do, as long as it has to be scaled.
    (await scaled(blank, side / 2, side / 2)).close();
  } finally {
    blank.close();
  }
}

/** What answers the page's messages once the recording is open. */
function serve(table: FrameTable, url: string): (message: ToDragWorker) => void {
  /** The one thing in this file that changes, and only `dispatch` changes it. */
  let state = IDLE;
  /** How to stop each step that has been started. */
  const stops = new WeakMap<Step, AbortController>();

  function dispatch(event: Event): void {
    const outcome = reduce(table, state, event);
    state = outcome.state;
    outcome.effects.forEach(perform);
  }

  function perform(effect: Effect): void {
    const { step } = effect;
    if (effect.type === "abandon") {
      stops.get(step)?.abort();
      return;
    }
    const stop = new AbortController();
    stops.set(step, stop);
    run(table, url, step, effect.data, stop.signal).then(
      (data) => dispatch({ type: "sent", step, data }),
      (error: unknown) => {
        // An abandoned step rejects, and that is not a failure.
        if (!stop.signal.aborted) fail(error);
      },
    );
  }

  return (message) => {
    if (message.type === "show" || message.type === "endDrag") dispatch(message);
    else if (message.type === "warmUp") warmUp().catch(() => {});
  };
}

// The first message opens the recording. The rest are answered once it is open.
addEventListener(
  "message",
  ({ data: first }: MessageEvent<ToDragWorker>) => {
    if (first.type !== "open") return;
    open(first.url)
      .then((table) => {
        const answer = serve(table, first.url);
        addEventListener("message", ({ data }: MessageEvent<ToDragWorker>) => answer(data));
        post({ type: "ready" });
      })
      .catch(fail);
  },
  { once: true },
);
