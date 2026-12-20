// The slice of AudioWorkletGlobalScope the mixer processor touches.
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor();
}
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;
declare const currentTime: number;
declare const sampleRate: number;
