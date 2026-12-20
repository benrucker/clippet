// The app's own URL scheme, served by the main process (see main/protocol.ts):
//
//   clippet://media/?p=<path>          the clip itself, with Range support for seeking
//   clippet://pcm/?p=<path>&t=N&c=N    one audio track decoded to f32le stereo 48 kHz
//   clippet://thumb/<name>             a cached thumbnail

export const SCHEME = "clippet";

export const mediaUrl = (path: string): string => `${SCHEME}://media/?p=${encodeURIComponent(path)}`;

export const pcmUrl = (path: string, track: number, channels: number): string =>
  `${SCHEME}://pcm/?p=${encodeURIComponent(path)}&t=${track}&c=${channels}`;

export const thumbUrl = (name: string): string => `${SCHEME}://thumb/${name}`;
