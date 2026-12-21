export interface Clip {
  /** Absolute path. */
  path: string;
  /** File name without extension. */
  name: string;
  mtimeMs: number;
  size: number;
  /** An original with the same file name sits in `archived/`. */
  edited: boolean;
}

export interface Game {
  name: string;
  /** Most recent first. */
  clips: Clip[];
  latestMs: number;
}

export interface Library {
  root: string;
  /** Most recently clipped first. */
  games: Game[];
}

export interface AudioTrackInfo {
  /** Index among the file's audio streams (0-based). */
  index: number;
  name: string;
  /** Extra context shown under the name, e.g. "Track 1". */
  hint: string;
  channels: number;
  /** This track carries the microphone. */
  mic: boolean;
}

/** The selected part of a clip, in seconds. */
export interface Trim {
  start: number;
  end: number;
}

export interface ClipInfo {
  path: string;
  duration: number;
  pixFmt: string;
  audio: AudioTrackInfo[];
  /** The selection saved the last time this clip was open, if it was trimmed. */
  trim?: Trim;
}

/** `error` is the reason, ready to show: a rejected IPC call would arrive wrapped in Electron's own text. */
export type ProbeResult = { ok: true; info: ClipInfo } | { ok: false; error: string };

export interface TrackSetting {
  /** Fader level in dB. At or below MIN_DB the track is silent. */
  db: number;
  mono: boolean;
}

export const DEFAULT_TRACK: Readonly<TrackSetting> = { db: 0, mono: false };

export type Route =
  | { name: "games" }
  | { name: "clips"; game: string }
  | { name: "editor"; game: string; clip: string };

export interface WindowBounds {
  width: number;
  height: number;
  x?: number;
  y?: number;
  maximized?: boolean;
}

export interface Config {
  clipsDir: string | null;
  route: Route;
  /** Fader levels by audio track index; shared by every clip. */
  tracks: { db: number }[];
  /**
   * Mono toggles the user set by hand, by track index. Until one is set, the
   * microphone track plays in mono and every other track in stereo.
   */
  monoChoice?: (boolean | null)[];
  window?: WindowBounds;
}

/** The part of the config the renderer may change. The rest belongs to the main process. */
export type RendererConfig = Pick<Config, "route" | "tracks" | "monoChoice">;

export type MicState = "ok" | "silent" | "none";

export interface ThumbResult {
  url: string | null;
  duration: number;
  /** `silent`: the clip has a microphone track with nothing on it. `none`: no microphone track. */
  mic: MicState;
}

/** What a clip gets when its thumbnail could not be made. */
export const NO_THUMB: Readonly<ThumbResult> = { url: null, duration: 0, mic: "none" };

export interface ExportRequest {
  path: string;
  start: number;
  end: number;
  /** Output file name, without extension. */
  name: string;
  /** One per audio track in the clip. */
  tracks: TrackSetting[];
}

export interface ExportProgress {
  fraction: number;
  encoder: string;
}

export type ExportResult = { ok: true; outputPath: string } | { ok: false; cancelled: boolean; error: string };

export interface EncoderInfo {
  label: string;
  gpu: boolean;
}

export interface ClippetApi {
  initialConfig: Config;
  /** Physical memory installed in this machine. */
  memoryBytes: number;
  /**
   * Physical memory that is free right now. On Windows that counts what the
   * system would give back at once, such as its file cache.
   */
  freeMemoryBytes: () => number;
  setConfig: (patch: Partial<RendererConfig>) => void;
  chooseClipsDir: () => Promise<string | null>;
  scan: () => Promise<Library | null>;
  thumb: (path: string) => Promise<ThumbResult>;
  probe: (path: string) => Promise<ProbeResult>;
  /** Remembers a clip's selection. `null` forgets it (the whole clip is selected). */
  setTrim: (path: string, trim: Trim | null) => void;
  encoder: () => Promise<EncoderInfo>;
  exportClip: (req: ExportRequest) => Promise<ExportResult>;
  cancelExport: () => void;
  onExportProgress: (cb: (p: ExportProgress) => void) => () => void;
  showInFolder: (path: string) => void;
}
