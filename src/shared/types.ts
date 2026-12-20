export interface Clip {
  /** Absolute path. */
  path: string;
  /** File name without extension. */
  name: string;
  ext: string;
  mtimeMs: number;
  size: number;
  /** An original with the same file name sits in `archived/`. */
  edited: boolean;
}

export interface Game {
  name: string;
  dir: string;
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
  sampleRate: number;
  codec: string;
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
  width: number;
  height: number;
  fps: number;
  videoCodec: string;
  pixFmt: string;
  audio: AudioTrackInfo[];
  /** The selection saved the last time this clip was open, if it was trimmed. */
  trim?: Trim;
}

export interface TrackSetting {
  /** Fader level in dB. At or below MIN_DB the track is silent. */
  db: number;
  mono: boolean;
}

export type Route =
  | { name: 'games' }
  | { name: 'clips'; game: string }
  | { name: 'editor'; game: string; clip: string };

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
  /** Mixer settings by audio track index; shared by every clip. */
  tracks: TrackSetting[];
  /**
   * Mono toggles the user set by hand, by track index. Until one is set, the
   * microphone track plays in mono and every other track in stereo.
   */
  monoChoice?: (boolean | null)[];
  window?: WindowBounds;
}

export type MicState = 'ok' | 'silent' | 'none';

export interface ThumbResult {
  url: string | null;
  duration: number;
  /** `silent`: the clip has a microphone track with nothing on it. `none`: no microphone track. */
  mic: MicState;
}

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

export type ExportResult =
  | { ok: true; outputPath: string; archivedPath: string; encoder: string }
  | { ok: false; cancelled: boolean; error: string };

export interface EncoderInfo {
  id: string;
  label: string;
  gpu: boolean;
}

export interface ClippetApi {
  initialConfig: Config;
  setConfig(patch: Partial<Config>): void;
  chooseClipsDir(): Promise<string | null>;
  scan(): Promise<Library | null>;
  thumb(path: string): Promise<ThumbResult>;
  probe(path: string): Promise<ClipInfo>;
  /** Remembers a clip's selection. `null` forgets it (the whole clip is selected). */
  setTrim(path: string, trim: Trim | null): void;
  encoder(): Promise<EncoderInfo>;
  exportClip(req: ExportRequest): Promise<ExportResult>;
  cancelExport(): void;
  onExportProgress(cb: (p: ExportProgress) => void): () => void;
  showInFolder(path: string): void;
}
