import { dbToGain, SAMPLE_RATE } from "@shared/mix";
import type { TrackSetting } from "@shared/types";
import { api } from "./api";
import {
  BYTES_PER_FRAME,
  fitsInMemory,
  isReady,
  isStreamed,
  opening,
  reduce,
  type Effect,
  type Event,
  type State,
} from "./mixerLoadState";
import { workletSource, type FromWorklet, type ToWorklet } from "./mixerWorklet";

/** Waveform resolution: peak buckets across the whole clip, per track. */
export const PEAK_BUCKETS = 2400;
/** PCM is handed to the worklet in blocks of this size; a whole number of frames. */
const BLOCK_BYTES = 1 << 19;
/** Room kept after the clip's length, for audio that runs a little past the picture. */
const TAIL_FRAMES = SAMPLE_RATE / 2;

/**
 * How the preview plays a clip's audio when it cannot do it the usual way.
 *
 * `streamed` means the clip does not fit in memory, because it is too long or
 * too little memory is free, so the mixer reads its audio from disk around the
 * playhead. Everything still works, but after a far jump playback waits a
 * moment for the audio there.
 *
 * `video` means the mixer could not start, so the video element plays its own
 * audio. That is the clip's first track as recorded, and the faders do not
 * reach it.
 *
 * Neither changes the export.
 */
export type AudioFallback = "streamed" | "video";

/** Where to fetch a track's decoded audio from, beginning `start` whole seconds into the clip. */
export type TrackSource = (start: number) => string;

type Pcm = Float32Array<ArrayBuffer>;

/** One recording's audio as it comes in. mixerLoadState.ts decides what is read and streamed, and this does it. */
interface Loading {
  /** What is known of how far the audio has come in. */
  state: () => State;
  dispatch: (event: Event) => void;
  /** Stops every decoder. Nothing of the recording's reaches the worklet after this. */
  close: () => void;
}

/** Fold a block of interleaved stereo into the waveform's peak buckets. `scale` is buckets per frame. */
function addPeaks(peaks: Float32Array, pcm: Float32Array, frame: number, scale: number): void {
  const frames = pcm.length >> 1;
  for (let f = 0; f < frames; f++) {
    const b = ((frame + f) * scale) | 0;
    if (b >= PEAK_BUCKETS) break;
    const l = Math.abs(pcm[2 * f]!);
    const r = Math.abs(pcm[2 * f + 1]!);
    if (l > peaks[2 * b]!) peaks[2 * b] = l;
    if (r > peaks[2 * b + 1]!) peaks[2 * b + 1] = r;
  }
}

/**
 * Main-thread side of the preview mixer: one AudioContext for the app's
 * lifetime, feeding decoded PCM to the worklet and mirroring its clock.
 */
export class Mixer {
  private static instance: Promise<Mixer> | null = null;

  static get(): Promise<Mixer> {
    Mixer.instance ??= Mixer.start().catch((e: unknown) => {
      // Not kept, so the next clip gets a fresh attempt.
      Mixer.instance = null;
      throw e;
    });
    return Mixer.instance;
  }

  private static async start(): Promise<Mixer> {
    const ctx = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: "interactive" });
    const url = URL.createObjectURL(new Blob([workletSource], { type: "text/javascript" }));
    try {
      await ctx.audioWorklet.addModule(url);
      const node = new AudioWorkletNode(ctx, "clippet-mixer", {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });
      node.connect(ctx.destination);
      return new Mixer(ctx, node);
    } catch (e) {
      void ctx.close();
      throw e;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  playing = false;
  /** Raw |sample| maxima (1 = full scale), interleaved [L, R] per bucket, per track. */
  peaks: Float32Array[] = [];
  /** Fraction of each track decoded so far. */
  loaded: number[] = [];
  /** Goes up whenever `peaks` or `loaded` gain data, so that the timeline can tell when to draw them again. */
  peaksVersion = 0;

  /** Loudest post-fader sample since they were last taken: [L, R] per track, then the mix bus. */
  private levels = new Float32Array(2);
  /** What `takeLevels` gave last, to be filled next. */
  private spareLevels = new Float32Array(2);
  private gen = 0;
  private seq = 0;
  private pos = 0;
  private posTime = 0;
  /** The recording that is open, while one is. */
  private loading: Loading | null = null;

  private constructor(
    private ctx: AudioContext,
    private node: AudioWorkletNode,
  ) {
    node.port.onmessage = (e: MessageEvent<FromWorklet>) => {
      const d = e.data;
      if (d.gen !== this.gen || d.seq !== this.seq) return;
      this.pos = d.pos;
      this.posTime = d.time;
      this.playing = d.playing;
      const n = Math.min(d.peaks.length, this.levels.length);
      for (let i = 0; i < n; i++) {
        const peak = d.peaks[i]!;
        if (peak > this.levels[i]!) this.levels[i] = peak;
      }
      this.loading?.dispatch({ type: "playedTo", playhead: this.frameNow() });
    };
  }

  private post(msg: ToWorklet, transfer?: Transferable[]): void {
    this.node.port.postMessage(msg, transfer ?? []);
  }

  /** The clip does not fit in memory, so its audio is streamed for as long as it is open. */
  get streamed(): boolean {
    return this.loading !== null && isStreamed(this.loading.state());
  }

  /**
   * The loudest post-fader samples since this was last called: [L, R] per
   * track, then the mix bus. What it returns is good until the next call.
   */
  takeLevels(): Float32Array {
    const taken = this.levels;
    this.levels = this.spareLevels;
    this.levels.fill(0);
    this.spareLevels = taken;
    return taken;
  }

  /**
   * Start bringing a clip's tracks in. Playback can begin before this finishes.
   * `at` is where the playhead is, in seconds, which is where sound is wanted first.
   */
  load(sources: TrackSource[], duration: number, settings: TrackSetting[], at = 0): void {
    this.unload();
    const clipFrames = Math.ceil(duration * SAMPLE_RATE);
    const frames = clipFrames + TAIL_FRAMES;
    const whole = fitsInMemory(frames, sources.length, api.memoryBytes, api.freeMemoryBytes());

    void this.ctx.resume();
    const gen = ++this.gen;
    this.peaks = sources.map(() => new Float32Array(PEAK_BUCKETS * 2));
    this.loaded = sources.map(() => 0);
    this.levels = new Float32Array(sources.length * 2 + 2);
    this.spareLevels = new Float32Array(sources.length * 2 + 2);
    this.playing = false;
    this.post({
      type: "init",
      gen,
      frames,
      whole,
      gains: settings.map((s) => dbToGain(s.db)),
      monos: settings.map((s) => (s.mono ? 1 : 0)),
      dehums: settings.map((s) => (s.effects.dehum ? 1 : 0)),
    });
    this.loading = this.open(sources, clipFrames, whole, gen, this.peaks, this.loaded);
    // The worklet starts every clip at frame 0. Audio is fetched around the
    // playhead, so both sides have to agree where it is. This also starts the
    // stream, if the whole tracks will not reach the playhead in time.
    this.moveTo(Math.max(0, at), true);
  }

  /**
   * Starts reading a recording's tracks, and streams them as mixerLoadState.ts
   * decides. Everything of the recording's is held here and by what this
   * returns, so that nothing of it outlives `close`.
   */
  private open(
    sources: TrackSource[],
    clipFrames: number,
    whole: boolean,
    gen: number,
    peaks: Float32Array[],
    loaded: number[],
  ): Loading {
    /** Stops everything of this recording's. */
    const stop = new AbortController();
    /** The one thing of the recording's loading that changes, and only `dispatch` changes it. */
    let state = opening(sources.length, whole);
    /** How to stop each run of streaming decoders, by its number. */
    const runs = new Map<number, AbortController>();
    /** The block each streaming decoder has ready, by its track, and how to let the decoder read on or give up. */
    const inHand = new Map<number, { pcm: Pcm; go: () => void; giveUp: (reason: unknown) => void }>();

    const dispatch = (event: Event): void => {
      if (stop.signal.aborted) return;
      const outcome = reduce(state, event);
      state = outcome.state;
      outcome.effects.forEach(perform);
    };

    /** Stops the decoders that are streaming. Their abort keeps them from handing anything more over. */
    const stopStreaming = (): void => {
      for (const run of runs.values()) run.abort();
      runs.clear();
      for (const { giveUp } of inHand.values()) giveUp(new DOMException("The stream was stopped", "AbortError"));
      inHand.clear();
    };

    const perform = (effect: Effect): void => {
      switch (effect.type) {
        case "wait": {
          const { wait } = effect;
          const over = (): void =>
            dispatch({ type: "waited", wait, playhead: this.frameNow(), now: performance.now() });
          setTimeout(over, effect.ms);
          return;
        }
        case "feed": {
          const { track, frame, drop } = effect;
          const held = inHand.get(track);
          if (!held) return;
          inHand.delete(track);
          const { pcm } = held;
          this.post({ type: "block", gen, track, frame, length: pcm.length, buffer: pcm.buffer, drop }, [pcm.buffer]);
          held.go();
          return;
        }
        case "restream": {
          const { run, seconds } = effect;
          stopStreaming();
          this.post({ type: "flush" });
          const stopRun = new AbortController();
          runs.set(run, stopRun);
          sources.forEach((source, track) => {
            const over = (): void => {
              if (!stopRun.signal.aborted) dispatch({ type: "streamOver", run, track });
            };
            // The decoder waits here until its block is taken, so it never runs far ahead of the playhead.
            const offer = (pcm: Pcm): Promise<void> =>
              new Promise<void>((go, giveUp) => {
                stopRun.signal.throwIfAborted();
                inHand.set(track, { pcm, go, giveUp });
                dispatch({ type: "block", run, track, frames: pcm.length / 2, playhead: this.frameNow() });
              });
            this.read(source(seconds), stopRun.signal, offer).then(over, over);
          });
          return;
        }
        case "endStream":
          stopStreaming();
          // Soft, so that a track still playing from the stream crosses over first.
          this.post({ type: "flush", soft: true });
      }
    };

    // One pass over each whole track. It always draws the waveform, and when
    // the clip fits in memory it is also what fills the worklet.
    const scale = PEAK_BUCKETS / clipFrames;
    sources.forEach((source, track) => {
      const trackPeaks = peaks[track];
      if (!trackPeaks) return;
      // Over, whether it reached the end or could not be decoded. A track that
      // could not be simply stays silent from there.
      const over = (): void => dispatch({ type: "wholeOver", track });
      this.read(source(0), stop.signal, (pcm) => {
        const frame = state.filled[track] ?? 0;
        addPeaks(trackPeaks, pcm, frame, scale);
        const length = pcm.length;
        if (whole) this.post({ type: "chunk", gen, track, frame, length, buffer: pcm.buffer }, [pcm.buffer]);
        const read = frame + length / 2;
        loaded[track] = Math.min(1, read / clipFrames);
        this.peaksVersion++;
        dispatch({ type: "wholeRead", track, frames: read });
      }).then(() => {
        if (stop.signal.aborted) return;
        loaded[track] = 1;
        this.peaksVersion++;
        over();
      }, over);
    });

    return {
      state: () => state,
      dispatch,
      close() {
        stop.abort();
        stopStreaming();
      },
    };
  }

  unload(): void {
    this.loading?.close();
    this.loading = null;
    this.gen++;
    this.playing = false;
    this.peaks = [];
    this.loaded = [];
    this.post({ type: "reset" });
    void this.ctx.suspend();
  }

  /**
   * Reads a decoded track, handing it over in blocks of whole frames as they
   * fill. A block is not read until the one before has been taken, so a slow
   * `each` holds the decoder back with it. Rejects once `signal` aborts.
   */
  private async read(url: string, signal: AbortSignal, each: (pcm: Pcm) => void | Promise<void>): Promise<void> {
    const res = await fetch(url, { signal });
    if (!res.ok || !res.body) throw new Error(`decode failed (${res.status})`);
    const reader = res.body.getReader();
    let block = new Uint8Array(BLOCK_BYTES);
    let fill = 0;

    // Hands over the whole frames gathered so far. Called on a full block, which
    // holds no partial frame, and once more for whatever is left at the end.
    const flush = async (): Promise<void> => {
      const frames = Math.floor(fill / BYTES_PER_FRAME);
      if (!frames) return;
      const pcm = new Float32Array(block.buffer, 0, frames * 2);
      block = new Uint8Array(BLOCK_BYTES);
      fill = 0;
      await each(pcm);
      signal.throwIfAborted();
    };

    for (;;) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      let off = 0;
      while (off < value.length) {
        const n = Math.min(value.length - off, BLOCK_BYTES - fill);
        block.set(value.subarray(off, off + n), fill);
        fill += n;
        off += n;
        if (fill === BLOCK_BYTES) await flush();
      }
    }
    await flush();
  }

  /** The clip frame the worklet is rendering about now. */
  private frameNow(): number {
    return this.pos + (this.playing ? Math.round((this.ctx.currentTime - this.posTime) * SAMPLE_RATE) : 0);
  }

  setTrack(track: number, s: TrackSetting): void {
    this.post({ type: "params", track, gain: dbToGain(s.db), mono: s.mono ? 1 : 0, dehum: s.effects.dehum ? 1 : 0 });
  }

  /** How far ahead of the speakers the worklet's clock runs. */
  get latency(): number {
    return (this.ctx.outputLatency || 0) + this.ctx.baseLatency;
  }

  play(time: number): void {
    void this.ctx.resume();
    this.playing = true;
    this.pos = Math.round(time * SAMPLE_RATE);
    this.posTime = this.ctx.currentTime;
    this.post({ type: "play", seq: ++this.seq, frame: this.pos });
    this.jumped(true);
  }

  seek(time: number): void {
    this.moveTo(time, this.playing);
  }

  /**
   * Tells a paused mixer where playback will pick up. A clip that is in memory
   * needs no notice. One that is streamed, or still coming in, uses it to get
   * the audio there, at once if playback is `waiting` on it, and otherwise
   * when the playhead has settled.
   */
  cue(time: number, waiting = false): void {
    if (this.loading?.state().stream) this.moveTo(time, waiting);
  }

  private moveTo(time: number, urgent: boolean): void {
    this.pos = Math.round(time * SAMPLE_RATE);
    this.posTime = this.ctx.currentTime;
    this.post({ type: "seek", seq: ++this.seq, frame: this.pos });
    this.jumped(urgent);
  }

  /** The playhead has jumped. If a stream is in use, it may have to start again from there. */
  private jumped(urgent: boolean): void {
    this.loading?.dispatch({ type: "moved", playhead: this.pos, urgent, now: performance.now() });
  }

  /**
   * Whether the audio at `time` is loaded and can play. A clip that is in
   * memory always says yes. One that is streamed, or still coming in, says no
   * just after a jump to somewhere it has no audio for yet, or if the disk
   * falls behind, and the picture should wait for it.
   */
  ready(time: number): boolean {
    return !this.loading || isReady(this.loading.state(), Math.round(time * SAMPLE_RATE));
  }

  pause(): void {
    this.playing = false;
    this.post({ type: "pause", seq: ++this.seq });
  }

  /** Clip time, in seconds, that is coming out of the speakers right now. */
  heardTime(): number {
    const rendered = this.pos / SAMPLE_RATE + (this.playing ? this.ctx.currentTime - this.posTime : 0);
    return rendered - this.latency;
  }
}
