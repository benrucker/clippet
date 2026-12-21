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
 * single buffer of 2 GiB or more, so a longer track is streamed instead.
 */
const MAX_TRACK_BYTES = 2e9;
/**
 * The share of the machine's memory all the tracks together may take, so a
 * preview never pushes it into paging. A clip that needs more is streamed too.
 */
const MEMORY_SHARE = 0.5;
/**
 * How much of the memory that is free when a clip opens must stay free once
 * its tracks are in. A clip that would leave less is streamed as well, which
 * is what keeps a small or busy machine out of trouble.
 */
const FREE_HEADROOM_BYTES = 2e9;
/** Room kept after the clip's length, for audio that runs a little past the picture. */
const TAIL_FRAMES = SAMPLE_RATE / 2;

// A stream brings the audio around the playhead, about 46 MB a track. It is all
// a clip that does not fit in memory ever has. A clip that fits uses one only until its
// whole tracks have come in, so that sound never waits on them.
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
/** A clip is ready to play somewhere once every track has this much audio from there on. */
const READY_FRAMES = SAMPLE_RATE / 2;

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

/** The audio being streamed around the playhead. */
interface Stream {
  sources: TrackSource[];
  /** Stops the decoders now running. */
  abort: AbortController | null;
  /** The clip frame those decoders began at. */
  start: number;
  /** The worklet may have let go of everything before this frame. */
  kept: number;
  /** Frames handed to the worklet since `start`, per track. Infinity once the track's decoder has no more to give. */
  fed: number[];
  /** When the decoders were started, by `performance.now()`. */
  startedAt: number;
  /** A new stream waiting to start. */
  timer: number | undefined;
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
  /** Set whenever `peaks` gained data; the timeline clears it after drawing. */
  peaksDirty = false;
  /** Loudest post-fader sample since last read: [L, R] per track, then the mix bus. */
  levels = new Float32Array(2);

  private gen = 0;
  private seq = 0;
  private pos = 0;
  private posTime = 0;
  private abort: AbortController | null = null;
  /** The clip fits in memory, and its tracks are being decoded into it whole, or have been. */
  private whole = false;
  /**
   * Frames of each track its whole decode has read so far. Infinity once that
   * decode is over, whether or not it got to the end.
   */
  private filled: number[] = [];
  /** Set until the whole tracks are in, and for good when the clip does not fit in memory. */
  private stream: Stream | null = null;
  /** Streams held back until the playhead moves on. */
  private held: (() => void)[] = [];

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
      this.release();
    };
  }

  private post(msg: ToWorklet, transfer?: Transferable[]): void {
    this.node.port.postMessage(msg, transfer ?? []);
  }

  /** The clip does not fit in memory, so its audio is streamed for as long as it is open. */
  get streamed(): boolean {
    return this.stream !== null && !this.whole;
  }

  /**
   * Start bringing a clip's tracks in. Playback can begin before this finishes.
   * `at` is where the playhead is, in seconds, which is where sound is wanted first.
   */
  load(sources: TrackSource[], duration: number, settings: TrackSetting[], at = 0): void {
    this.unload();
    const clipFrames = Math.ceil(duration * SAMPLE_RATE);
    const frames = clipFrames + TAIL_FRAMES;
    const trackBytes = frames * BYTES_PER_FRAME;
    const allBytes = trackBytes * sources.length;
    const whole =
      trackBytes <= MAX_TRACK_BYTES &&
      allBytes <= api.memoryBytes * MEMORY_SHARE &&
      allBytes <= api.freeMemoryBytes() - FREE_HEADROOM_BYTES;

    void this.ctx.resume();
    const gen = ++this.gen;
    this.peaks = sources.map(() => new Float32Array(PEAK_BUCKETS * 2));
    this.loaded = sources.map(() => 0);
    this.levels = new Float32Array(sources.length * 2 + 2);
    this.whole = whole;
    this.filled = sources.map(() => 0);
    this.playing = false;
    this.post({
      type: "init",
      gen,
      frames,
      whole,
      gains: settings.map((s) => dbToGain(s.db)),
      monos: settings.map((s) => (s.mono ? 1 : 0)),
    });

    // One pass over each whole track. It always draws the waveform, and when
    // the clip fits in memory it is also what fills the worklet.
    const { signal } = (this.abort = new AbortController());
    const scale = PEAK_BUCKETS / clipFrames;
    sources.forEach((source, track) => {
      const peaks = this.peaks[track];
      if (!peaks) return;
      const loaded = this.loaded;
      let frame = 0;
      // Over, whether it reached the end or could not be decoded. A track that
      // could not be simply stays silent from there.
      const settle = (): void => {
        if (signal.aborted) return;
        this.filled[track] = Infinity;
        this.wholeIn();
      };
      this.read(source(0), signal, (pcm) => {
        addPeaks(peaks, pcm, frame, scale);
        const length = pcm.length;
        if (whole) this.post({ type: "chunk", gen, track, frame, length, buffer: pcm.buffer }, [pcm.buffer]);
        frame += length / 2;
        this.filled[track] = frame;
        loaded[track] = Math.min(1, frame / clipFrames);
        this.peaksDirty = true;
      }).then(() => {
        loaded[track] = 1;
        this.peaksDirty = true;
        settle();
      }, settle);
    });

    // Not started yet, so it holds nothing: `kept` is past every frame.
    this.stream = {
      sources,
      abort: null,
      start: 0,
      kept: Infinity,
      fed: sources.map(() => 0),
      startedAt: 0,
      timer: undefined,
    };
    // The worklet starts every clip at frame 0. Audio is fetched around the
    // playhead, so both sides have to agree where it is. This also starts the
    // stream, if the whole tracks will not reach the playhead in time.
    this.moveTo(Math.max(0, at), true);
  }

  /**
   * Called as each whole track's decode ends. Once they all have, the clip is
   * in memory and the stream that stood in for it is done with.
   */
  private wholeIn(): void {
    if (!this.whole || !this.filled.every((filled) => filled === Infinity)) return;
    this.endStream();
    // Soft, so that a track still playing from the stream crosses over first.
    this.post({ type: "flush", soft: true });
  }

  private endStream(): void {
    const s = this.stream;
    if (!s) return;
    clearTimeout(s.timer);
    s.abort?.abort();
    this.stream = null;
    // Wakes the readers being held back, so that they see the abort.
    this.release();
  }

  unload(): void {
    this.abort?.abort();
    this.abort = null;
    this.endStream();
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
  private async read(
    url: string,
    signal: AbortSignal,
    each: (pcm: Float32Array<ArrayBuffer>) => void | Promise<void>,
  ): Promise<void> {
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

  /** Lets every held stream look again at whether it may go on. */
  private release(): void {
    if (!this.held.length) return;
    const held = this.held;
    this.held = [];
    for (const go of held) go();
  }

  /**
   * Abandons what is being streamed and starts again from just before the
   * playhead. The worklet plays silence there until the first blocks arrive,
   * a moment later.
   */
  private restream(s: Stream): void {
    clearTimeout(s.timer);
    s.timer = undefined;
    s.abort?.abort();
    const { signal } = (s.abort = new AbortController());
    const seconds = Math.max(0, Math.floor(this.frameNow() / SAMPLE_RATE) - LEAD_IN_SECONDS);
    s.start = s.kept = seconds * SAMPLE_RATE;
    s.fed.fill(0);
    s.startedAt = performance.now();
    // The old streams stop on their abort before posting anything more, so
    // nothing of theirs can reach the worklet after this.
    this.post({ type: "flush" });
    this.release();

    const gen = this.gen;
    s.sources.forEach((source, track) => {
      const ended = (): void => {
        if (!signal.aborted) s.fed[track] = Infinity;
      };
      const fed = (): number => s.fed[track] ?? 0;
      this.read(source(seconds), signal, async (pcm) => {
        // Far enough ahead. Wait here, and the decoder waits with it.
        while (s.start + fed() - this.frameNow() > AHEAD_FRAMES) {
          await new Promise<void>((go) => this.held.push(go));
          signal.throwIfAborted();
        }
        const drop = this.frameNow() - BEHIND_FRAMES;
        if (drop > s.kept) s.kept = drop;
        const frame = s.start + fed();
        const length = pcm.length;
        this.post({ type: "block", gen, track, frame, length, buffer: pcm.buffer, drop }, [pcm.buffer]);
        s.fed[track] = fed() + length / 2;
      }).then(ended, ended);
    });
  }

  /**
   * Called when the playhead has jumped while a stream is in use. If the audio
   * there is not held and not about to arrive, a new stream is started from
   * there. When playback is waiting on it (`urgent`) that happens as soon as it may.
   */
  private follow(urgent: boolean): void {
    const s = this.stream;
    if (!s) return;
    clearTimeout(s.timer);
    s.timer = undefined;
    if (this.inReach(s)) {
      // A stream held back behind the old playhead may now have room.
      this.release();
      return;
    }
    const wait = urgent ? Math.max(0, s.startedAt + RESTREAM_MS - performance.now()) : RESTREAM_MS;
    s.timer = window.setTimeout(() => this.restream(s), wait);
  }

  /** Whether the audio at the playhead is held already, or will be sooner than a new stream could bring it. */
  private inReach(s: Stream): boolean {
    // Each is as far along as its slowest track. A finished track holds nothing back.
    if (this.pos >= s.kept && this.pos <= s.start + Math.min(...s.fed) + REACH_FRAMES) return true;
    return this.whole && this.pos <= Math.min(...this.filled) + WHOLE_REACH_FRAMES;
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
    this.follow(true);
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
    if (this.stream) this.moveTo(time, waiting);
  }

  private moveTo(time: number, urgent: boolean): void {
    this.pos = Math.round(time * SAMPLE_RATE);
    this.posTime = this.ctx.currentTime;
    this.post({ type: "seek", seq: ++this.seq, frame: this.pos });
    this.follow(urgent);
  }

  /**
   * Whether the audio at `time` is loaded and can play. A clip that is in
   * memory always says yes. One that is streamed, or still coming in, says no
   * just after a jump to somewhere it has no audio for yet, or if the disk
   * falls behind, and the picture should wait for it.
   */
  ready(time: number): boolean {
    const s = this.stream;
    if (!s) return true;
    const frame = Math.round(time * SAMPLE_RATE);
    const need = frame + READY_FRAMES;
    const streaming = frame >= s.kept;
    // Each track plays from whichever of the two has it.
    return s.fed.every(
      (fed, track) => (streaming && s.start + fed >= need) || (this.whole && (this.filled[track] ?? 0) >= need),
    );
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
