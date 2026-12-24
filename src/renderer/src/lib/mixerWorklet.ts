import { coefficients, coldState, DEHUM, filterTrack } from "@shared/dehum";
import { mixTrack } from "@shared/mix";

// The preview mixer runs on the audio thread. It owns the decoded PCM for every
// track and mixes straight from memory, so tracks stay sample-locked to each
// other and a fader move is audible within one 128-frame quantum (2.7 ms).
//
// A track's audio comes from one of two places. A clip that fits in memory is
// decoded into it whole, from the start. Where that has not reached the
// playhead yet, and for a clip that does not fit at all, the track plays from
// a short run of streamed blocks around the playhead, which the main thread
// keeps topped up and replaces when playback jumps somewhere else. Everything
// downstream of the PCM is the same either way.
//
// A track with its Dehum filter switched in goes through the filter first and
// is mixed from what comes out. The filter remembers what it has just been
// over, so wherever playback lands it is first run over the audio that leads up
// to there. The export does the same, which keeps the two alike from the first
// sample.
//
// `processor` is shipped to the worklet as source text (see `workletSource`),
// so it may only reference its own parameters and worklet globals.

export type ToWorklet =
  /** `whole` makes room for every track in full. */
  | { type: "init"; gen: number; frames: number; whole: boolean; gains: number[]; monos: number[]; dehums: number[] }
  /** The next piece of a whole track. */
  | { type: "chunk"; gen: number; track: number; frame: number; length: number; buffer: ArrayBuffer }
  /** A block of streamed audio. The track's blocks that end at or before `drop` are let go. */
  | { type: "block"; gen: number; track: number; frame: number; length: number; buffer: ArrayBuffer; drop: number }
  /**
   * Forget every streamed block. `soft` waits until no track is playing from
   * one, for when the whole tracks have come in and the blocks are done with.
   */
  | { type: "flush"; soft?: boolean }
  | { type: "params"; track: number; gain: number; mono: number; dehum: number }
  | { type: "play"; seq: number; frame: number }
  | { type: "seek"; seq: number; frame: number }
  | { type: "pause"; seq: number }
  | { type: "reset" };

export interface FromWorklet {
  gen: number;
  /** Echo of the last transport command seen, so stale reports can be dropped. */
  seq: number;
  /** Next frame to be rendered. */
  pos: number;
  /** Context time at which `pos` will be rendered. */
  time: number;
  playing: boolean;
  /** Post-fader peaks since the last report: [L, R] per track, then the mix bus. */
  peaks: Float32Array;
}

function processor(
  mix: typeof mixTrack,
  filter: typeof filterTrack,
  cold: typeof coldState,
  sections: number[],
  lead: number,
): void {
  /** The Dehum filter's numbers, as `filter` takes them. */
  const coeffs = Float64Array.from(sections);

  interface Block {
    /** The clip frame its first sample belongs to. */
    frame: number;
    frames: number;
    pcm: Float32Array;
  }

  interface Track {
    /** The whole track, filled from the start. Empty when the clip does not fit in memory. */
    pcm: Float32Array<ArrayBuffer>;
    loaded: number;
    /** Streamed audio around the playhead, in order. */
    blocks: Block[];
    /** The last quantum played from `blocks`. */
    live: boolean;
    g: number;
    gTarget: number;
    m: number;
    mTarget: number;
    /** How much of the track is heard through the Dehum filter: 0 as recorded, 1 filtered. */
    h: number;
    hTarget: number;
    /** What the filter remembers of the audio it has just been over. */
    state: Float64Array;
    /** The filter is in, and `state` is of the audio that leads up to the playhead. */
    primed: boolean;
  }

  class ClippetMixer extends AudioWorkletProcessor {
    tracks: Track[] = [];
    gen = 0;
    seq = 0;
    frames = 0;
    pos = 0;
    playing = false;
    fade = 0;
    peaks = new Float32Array(2);
    sinceReport = 0;
    idleReported = false;
    /** A soft flush is waiting for the tracks to come off their blocks. */
    letGo = false;
    /** One quantum of a track as it comes out of its filter. */
    wet = new Float32Array(256);
    /** A filter's `state`, kept while the same stretch is filtered twice. */
    held = cold(coeffs);

    constructor() {
      super();
      this.port.onmessage = (e: MessageEvent<ToWorklet>) => this.receive(e.data);
    }

    receive(d: ToWorklet): void {
      switch (d.type) {
        case "init":
          this.gen = d.gen;
          this.frames = d.frames;
          this.tracks = d.gains.map((g, i) => ({
            pcm: new Float32Array(d.whole ? d.frames * 2 : 0),
            loaded: 0,
            blocks: [],
            live: false,
            g,
            gTarget: g,
            m: d.monos[i] ?? 0,
            mTarget: d.monos[i] ?? 0,
            h: d.dehums[i] ?? 0,
            hTarget: d.dehums[i] ?? 0,
            state: cold(coeffs),
            primed: false,
          }));
          this.peaks = new Float32Array(d.gains.length * 2 + 2);
          this.pos = 0;
          this.playing = false;
          this.fade = 0;
          this.idleReported = false;
          this.letGo = false;
          break;
        case "block": {
          const t = this.tracks[d.track];
          if (!t || d.gen !== this.gen) break;
          for (let b = t.blocks[0]; b && b.frame + b.frames <= d.drop; b = t.blocks[0]) t.blocks.shift();
          t.blocks.push({ frame: d.frame, frames: d.length / 2, pcm: new Float32Array(d.buffer, 0, d.length) });
          break;
        }
        case "chunk": {
          const t = this.tracks[d.track];
          if (!t || d.gen !== this.gen) break;
          const room = t.pcm.length - d.frame * 2;
          const n = Math.min(d.length, room);
          if (n > 0) {
            t.pcm.set(new Float32Array(d.buffer, 0, n), d.frame * 2);
            t.loaded = d.frame + n / 2;
          }
          break;
        }
        case "flush":
          if (d.soft) this.letGo = true;
          else this.drop();
          break;
        case "params": {
          const t = this.tracks[d.track];
          if (t) {
            t.gTarget = d.gain;
            t.mTarget = d.mono;
            t.hTarget = d.dehum;
          }
          break;
        }
        case "play":
          this.seq = d.seq;
          this.pos = d.frame;
          this.playing = true;
          this.landed();
          break;
        case "seek":
          this.seq = d.seq;
          this.pos = d.frame;
          this.idleReported = false;
          this.landed();
          break;
        case "pause":
          this.seq = d.seq;
          this.playing = false;
          break;
        case "reset":
          this.release();
          this.frames = 0;
          this.playing = false;
          this.fade = 0;
          break;
      }
    }

    /**
     * Lets go of every track. The whole tracks' memory is handed back now, by
     * emptying their buffers. Left to the collector it would stay taken until
     * the next clip, since an idle audio thread has no reason to collect.
     */
    release(): void {
      for (const t of this.tracks) t.pcm.buffer.transfer(0);
      this.tracks = [];
    }

    /** Forgets every streamed block. */
    drop(): void {
      for (const t of this.tracks) {
        t.blocks.length = 0;
        t.live = false;
      }
      this.letGo = false;
    }

    /** The playhead has jumped, so what plays next does not carry on from what played last. */
    landed(): void {
      for (const t of this.tracks) {
        t.live = false;
        t.primed = false;
      }
    }

    /**
     * Runs a track's filter, from cold, over the audio that leads up to the
     * playhead: the whole track's where that has come in as far as the
     * playhead, and the streamed blocks' otherwise. The two hold the same
     * samples, so it does not matter which of them then plays.
     */
    prime(t: Track): void {
      const from = this.pos - lead;
      t.state.fill(0);
      if (this.pos <= t.loaded) filter(t.pcm, t.loaded, from, lead, null, 1, 1, coeffs, t.state);
      else for (const k of t.blocks) filter(k.pcm, k.frames, from - k.frame, lead, null, 1, 1, coeffs, t.state);
      t.primed = true;
    }

    /**
     * Mixes the next `n` frames of a track from `pcm`, which holds `frames` of
     * it and has the playhead at its frame `at`. Through the filter, where the
     * track's is switched in or on its way in or out.
     */
    play(
      t: Track,
      pcm: Float32Array,
      frames: number,
      at: number,
      n: number,
      L: Float32Array,
      R: Float32Array,
      g0: number,
      g1: number,
      pi: number,
    ): void {
      if (!t.primed) {
        mix(pcm, frames, at, n, L, R, g0, g1, t.m, t.mTarget, this.peaks, pi);
        return;
      }
      if (this.wet.length < n * 2) this.wet = new Float32Array(n * 2);
      filter(pcm, frames, at, n, this.wet, t.h, t.hTarget, coeffs, t.state);
      mix(this.wet, n, 0, n, L, R, g0, g1, t.m, t.mTarget, this.peaks, pi);
    }

    /** Mixes whatever of a track's streamed blocks falls in the next `n` frames. Says whether any did. */
    stream(t: Track, n: number, L: Float32Array, R: Float32Array, g0: number, g1: number, pi: number): boolean {
      let any = false;
      // A quantum can straddle two blocks; each mixes its own part of it.
      for (const k of t.blocks) {
        const at = this.pos - k.frame;
        if (at < k.frames && at + n > 0) {
          this.play(t, k.pcm, k.frames, at, n, L, R, g0, g1, pi);
          any = true;
        }
      }
      return any;
    }

    process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
      const L = outputs[0]?.[0];
      if (!L) return true;
      const R = outputs[0]?.[1] ?? L;
      const n = L.length;
      const f0 = this.fade;
      const f1 = this.playing ? 1 : 0;
      const tracks = this.tracks;

      if (f0 === 0 && f1 === 0) {
        // Silent: let parameter changes land instantly, and report once.
        for (let i = 0; i < tracks.length; i++) {
          const t = tracks[i]!;
          t.g = t.gTarget;
          t.m = t.mTarget;
          t.h = t.hTarget;
        }
        if (this.letGo) this.drop();
        if (!this.idleReported) {
          this.idleReported = true;
          this.report(0);
        }
        return true;
      }

      const peaks = this.peaks;
      let live = false;
      for (let i = 0; i < tracks.length; i++) {
        const t = tracks[i]!;
        const whole = this.pos + n <= t.loaded;
        // A filter that is out remembers nothing, and starts over when it comes back in.
        if (t.h === 0 && t.hTarget === 0) t.primed = false;
        else if (!t.primed) this.prime(t);
        if (whole && t.live) {
          // The whole track has just reached the playhead. A stream is decoded
          // from a seek and can sit a few ms off it, so cross from one to the
          // other over this quantum instead of cutting. The filter goes over
          // each from where it was, since each is the audio at the playhead.
          this.held.set(t.state);
          this.stream(t, n, L, R, t.g, 0, i * 2);
          t.state.set(this.held);
          this.play(t, t.pcm, t.loaded, this.pos, n, L, R, 0, t.gTarget, i * 2);
          t.live = false;
        } else {
          // From the whole track where it has loaded, and from the stream where
          // it has not. With nothing streamed there either, what is left of the
          // whole track plays: its last few frames.
          t.live = !whole && this.stream(t, n, L, R, t.g, t.gTarget, i * 2);
          if (!t.live) this.play(t, t.pcm, t.loaded, this.pos, n, L, R, t.g, t.gTarget, i * 2);
        }
        live ||= t.live;
        t.g = t.gTarget;
        t.m = t.mTarget;
        t.h = t.hTarget;
      }
      if (this.letGo && !live) this.drop();

      // A one-quantum fade on start and stop keeps transport changes click-free.
      const df = (f1 - f0) / n;
      const bus = tracks.length * 2;
      let pl = peaks[bus]!;
      let pr = peaks[bus + 1]!;
      for (let i = 0; i < n; i++) {
        const f = f0 + df * (i + 1);
        const l = (L[i]! *= f);
        const r = R === L ? l : (R[i]! *= f);
        const al = l < 0 ? -l : l;
        const ar = r < 0 ? -r : r;
        if (al > pl) pl = al;
        if (ar > pr) pr = ar;
      }
      peaks[bus] = pl;
      peaks[bus + 1] = pr;

      this.fade = f1;
      this.pos += n;
      if (this.pos >= this.frames) this.playing = false;
      this.idleReported = false;

      this.sinceReport += n;
      if (this.sinceReport >= 768 || f1 === 0) this.report(n);
      return true;
    }

    report(n: number): void {
      this.sinceReport = 0;
      const msg: FromWorklet = {
        gen: this.gen,
        seq: this.seq,
        pos: this.pos,
        time: currentTime + n / sampleRate,
        playing: this.playing,
        peaks: this.peaks.slice(),
      };
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a MessagePort has no target origin
      this.port.postMessage(msg);
      this.peaks.fill(0);
    }
  }

  registerProcessor("clippet-mixer", ClippetMixer);
}

export const workletSource = `(${processor.toString()})(${[
  mixTrack.toString(),
  filterTrack.toString(),
  coldState.toString(),
  JSON.stringify([...coefficients(DEHUM)]),
  DEHUM.lead,
].join(", ")});`;
