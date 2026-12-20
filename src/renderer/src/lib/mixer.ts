import { dbToGain, SAMPLE_RATE } from "@shared/mix";
import type { TrackSetting } from "@shared/types";
import { api } from "./api";
import { workletSource, type FromWorklet, type ToWorklet } from "./mixerWorklet";

/** Waveform resolution: peak buckets across the whole clip, per track. */
export const PEAK_BUCKETS = 2400;
/** Interleaved stereo float32. */
const BYTES_PER_FRAME = 8;
/** PCM is handed to the worklet in blocks of this size; a whole number of frames. */
const BLOCK_BYTES = 1 << 19;
/**
 * Decoded audio is held in memory, one buffer per track. Chromium refuses any
 * single buffer of 2 GiB or more, so a longer track cannot be previewed.
 */
const MAX_TRACK_BYTES = 2e9;
/** The share of the machine's memory all the tracks together may take, so a preview never pushes it into paging. */
const MEMORY_SHARE = 0.5;
/** Room kept after the clip's length, for audio that runs a little past the picture. */
const TAIL_FRAMES = SAMPLE_RATE / 2;

export class ClipTooLongError extends Error {}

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
  /** Set whenever `peaks` gained data; the timeline clears it after drawing. */
  peaksDirty = false;
  /** Loudest post-fader sample since last read: [L, R] per track, then the mix bus. */
  levels = new Float32Array(2);

  private gen = 0;
  private seq = 0;
  private pos = 0;
  private posTime = 0;
  /** The clip's length in frames, not counting the tail. */
  private clipFrames = 0;
  private abort: AbortController | null = null;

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
    };
  }

  private post(msg: ToWorklet, transfer?: Transferable[]): void {
    this.node.port.postMessage(msg, transfer ?? []);
  }

  /** Start streaming a clip's tracks in. Playback can begin before this finishes. */
  load(urls: string[], duration: number, settings: TrackSetting[]): void {
    this.unload();
    const clipFrames = Math.ceil(duration * SAMPLE_RATE);
    const frames = clipFrames + TAIL_FRAMES;
    const trackBytes = frames * BYTES_PER_FRAME;
    if (trackBytes > MAX_TRACK_BYTES || trackBytes * urls.length > api.memoryBytes * MEMORY_SHARE) {
      throw new ClipTooLongError();
    }

    void this.ctx.resume();
    this.gen++;
    this.clipFrames = clipFrames;
    this.peaks = urls.map(() => new Float32Array(PEAK_BUCKETS * 2));
    this.loaded = urls.map(() => 0);
    this.levels = new Float32Array(urls.length * 2 + 2);
    this.pos = 0;
    this.playing = false;
    this.post({
      type: "init",
      gen: this.gen,
      frames,
      gains: settings.map((s) => dbToGain(s.db)),
      monos: settings.map((s) => (s.mono ? 1 : 0)),
    });

    const abort = (this.abort = new AbortController());
    const gen = this.gen;
    urls.forEach((url, track) => {
      this.pump(url, track, gen, abort.signal).catch(() => {
        /* aborted, or the track could not be decoded: it simply stays silent */
      });
    });
  }

  unload(): void {
    this.abort?.abort();
    this.abort = null;
    this.gen++;
    this.playing = false;
    this.peaks = [];
    this.loaded = [];
    this.post({ type: "reset" });
    void this.ctx.suspend();
  }

  private async pump(url: string, track: number, gen: number, signal: AbortSignal): Promise<void> {
    const res = await fetch(url, { signal });
    if (!res.ok || !res.body) throw new Error(`decode failed (${res.status})`);
    const reader = res.body.getReader();
    const peaks = this.peaks[track];
    if (!peaks) return;
    const clipFrames = this.clipFrames;
    const scale = PEAK_BUCKETS / clipFrames;
    let block = new Uint8Array(BLOCK_BYTES);
    let fill = 0;
    let frame = 0;

    // Sends the whole frames gathered so far. Called on a full block, which
    // holds no partial frame, and once more for whatever is left at the end.
    const flush = (): void => {
      const frames = Math.floor(fill / BYTES_PER_FRAME);
      if (!frames) return;
      const pcm = new Float32Array(block.buffer, 0, frames * 2);
      for (let f = 0; f < frames; f++) {
        const b = ((frame + f) * scale) | 0;
        if (b >= PEAK_BUCKETS) break;
        const l = Math.abs(pcm[2 * f]!);
        const r = Math.abs(pcm[2 * f + 1]!);
        if (l > peaks[2 * b]!) peaks[2 * b] = l;
        if (r > peaks[2 * b + 1]!) peaks[2 * b + 1] = r;
      }
      this.post({ type: "chunk", gen, track, frame, length: frames * 2, buffer: block.buffer }, [block.buffer]);
      frame += frames;
      fill = 0;
      block = new Uint8Array(BLOCK_BYTES);
      this.loaded[track] = Math.min(1, frame / clipFrames);
      this.peaksDirty = true;
    };

    for (;;) {
      const { done, value } = await reader.read();
      if (gen !== this.gen) {
        void reader.cancel();
        return;
      }
      if (done) break;
      let off = 0;
      while (off < value.length) {
        const n = Math.min(value.length - off, BLOCK_BYTES - fill);
        block.set(value.subarray(off, off + n), fill);
        fill += n;
        off += n;
        if (fill === BLOCK_BYTES) flush();
      }
    }
    flush();
    this.loaded[track] = 1;
    this.peaksDirty = true;
  }

  setTrack(track: number, s: TrackSetting): void {
    this.post({ type: "params", track, gain: dbToGain(s.db), mono: s.mono ? 1 : 0 });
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
  }

  seek(time: number): void {
    this.pos = Math.round(time * SAMPLE_RATE);
    this.posTime = this.ctx.currentTime;
    this.post({ type: "seek", seq: ++this.seq, frame: this.pos });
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
