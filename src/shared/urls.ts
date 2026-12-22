// The app's own URL scheme, served by the main process (see main/protocol.ts):
//
//   clippet://media/?p=<path>          the clip itself, with Range support for seeking
//   clippet://pcm/?p=<path>&t=N&c=N    one audio track decoded to f32le stereo 48 kHz;
//                                      &s=N starts it N whole seconds in, on the
//                                      sample the whole track has there
//   clippet://thumb/<name>             a cached thumbnail

export const SCHEME = "clippet";

export const mediaUrl = (path: string): string => `${SCHEME}://media/?p=${encodeURIComponent(path)}`;

export const pcmUrl = (path: string, track: number, channels: number, start = 0): string =>
  `${SCHEME}://pcm/?p=${encodeURIComponent(path)}&t=${track}&c=${channels}${start > 0 ? `&s=${start}` : ""}`;

export const thumbUrl = (name: string): string => `${SCHEME}://thumb/${name}`;
