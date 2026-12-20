import { mixTrack } from "@shared/mix";

// The preview mixer runs on the audio thread. It owns the decoded PCM for every
// track and mixes straight from memory, so tracks stay sample-locked to each
// other and a fader move is audible within one 128-frame quantum (2.7 ms).
//
// `processor` is shipped to the worklet as source text (see `workletSource`),
// so it may only reference its own parameter and worklet globals.

export type ToWorklet =
  | { type: "init"; gen: number; frames: number; gains: number[]; monos: number[] }
  | { type: "chunk"; gen: number; track: number; frame: number; length: number; buffer: ArrayBuffer }
  | { type: "params"; track: number; gain: number; mono: number }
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

function processor(mix: typeof mixTrack): void {
  interface Track {
    pcm: Float32Array;
    loaded: number;
    g: number;
    gTarget: number;
    m: number;
    mTarget: number;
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
            pcm: new Float32Array(d.frames * 2),
            loaded: 0,
            g,
            gTarget: g,
            m: d.monos[i] ?? 0,
            mTarget: d.monos[i] ?? 0,
          }));
          this.peaks = new Float32Array(d.gains.length * 2 + 2);
          this.pos = 0;
          this.playing = false;
          this.fade = 0;
          this.idleReported = false;
          break;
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
        case "params": {
          const t = this.tracks[d.track];
          if (t) {
            t.gTarget = d.gain;
            t.mTarget = d.mono;
          }
          break;
        }
        case "play":
          this.seq = d.seq;
          this.pos = d.frame;
          this.playing = true;
          break;
        case "seek":
          this.seq = d.seq;
          this.pos = d.frame;
          this.idleReported = false;
          break;
        case "pause":
          this.seq = d.seq;
          this.playing = false;
          break;
        case "reset":
          this.tracks = [];
          this.frames = 0;
          this.playing = false;
          this.fade = 0;
          break;
      }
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
        }
        if (!this.idleReported) {
          this.idleReported = true;
          this.report(0);
        }
        return true;
      }

      const peaks = this.peaks;
      for (let i = 0; i < tracks.length; i++) {
        const t = tracks[i]!;
        mix(t.pcm, t.loaded, this.pos, n, L, R, t.g, t.gTarget, t.m, t.mTarget, peaks, i * 2);
        t.g = t.gTarget;
        t.m = t.mTarget;
      }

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

export const workletSource = `(${processor.toString()})(${mixTrack.toString()});`;
