import type { z } from "zod";
import type { configSchema, effectsSchema, routeSchema, windowBoundsSchema } from "./configSchema";

/** A video file in the library. */
export interface VideoFile {
  /** Absolute path. */
  path: string;
  /** File name without extension. */
  name: string;
  mtimeMs: number;
  size: number;
}

/**
 * Names a file as it is now: the key changes when the file does. The caches
 * are keyed by it. The path comes first, and a Windows path holds no `|`.
 */
export const fileKey = (f: Pick<VideoFile, "path" | "mtimeMs" | "size">): string => `${f.path}|${f.mtimeMs}|${f.size}`;

/** A capture as ShadowPlay saved it. It sits directly in its game's folder, and Clippet never changes it. */
export type Recording = VideoFile;

/** Where a clip came from, as the tags in its own file say. */
export interface ClipOrigin {
  /** The file name of the recording it was cut from, as the export tagged it. `null` when the file has no tag. */
  source: string | null;
  /** The part of the recording it holds, when the file says. */
  range: Trim | null;
}

/** An export. It sits in the `clips` folder of its game. */
export interface Clip extends VideoFile, ClipOrigin {
  /** The path of the recording `source` names, while that recording is in the game's folder. */
  recording: string | null;
}

export interface Game {
  name: string;
  /** Most recent first. */
  recordings: Recording[];
  /** Most recent first. */
  clips: Clip[];
  /** When the newest recording was saved. A game with no recordings left goes by its newest clip. */
  latestMs: number;
}

export interface Library {
  root: string;
  /** Most recently recorded first. */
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

/** A part of a recording, in seconds. */
export interface Trim {
  start: number;
  end: number;
}

/** What the editor needs to know about the recording it opens. */
export interface RecordingInfo {
  path: string;
  duration: number;
  pixFmt: string;
  audio: AudioTrackInfo[];
  /** The selection saved the last time this recording was open, if it was trimmed. */
  trim?: Trim;
  /** The fader levels of the mix last set on this recording, in dB by track, once its mix has been changed. */
  levels?: number[];
  /** The mono toggles of that mix, by track. */
  mono?: boolean[];
  /** The effects of that mix, by track. */
  effects?: TrackEffects[];
}

/** `error` is the reason, ready to show: a rejected IPC call would arrive wrapped in Electron's own text. */
export type ProbeResult = { ok: true; info: RecordingInfo } | { ok: false; error: string };

export interface TrackSetting {
  /** Fader level in dB. At or below MIN_DB the track is silent. */
  db: number;
  mono: boolean;
  /** The effects the track has, and whether each is switched in. */
  effects: TrackEffects;
}

export const DEFAULT_TRACK: Readonly<TrackSetting> = { db: 0, mono: false, effects: {} };

/** Whether a track has the Dehum effect. Mains hum is the microphone's trouble, so only its track does. */
export const hasDehum = (track: Pick<AudioTrackInfo, "mic">): boolean => track.mic;

// The config's shape is defined once, as the schemas a saved file is checked against.
export type Route = z.infer<typeof routeSchema>;
export type WindowBounds = z.infer<typeof windowBoundsSchema>;
export type Config = z.infer<typeof configSchema>;
/** The effects switched in on one track. An effect the track does not have is left out. */
export type TrackEffects = z.infer<typeof effectsSchema>;

/** The part of the config the renderer may change. The rest belongs to the main process. */
export type RendererConfig = Pick<
  Config,
  "route" | "tracks" | "monoChoice" | "effectsChoice" | "gameTracks" | "gameMonoChoice" | "gameEffectsChoice"
>;

export type MicState = "ok" | "silent" | "none";

export interface ThumbResult {
  url: string | null;
  duration: number;
  /** `silent`: the file has a microphone track with nothing on it. `none`: no microphone track. */
  mic: MicState;
  /** The picture was made for this request, not found in the cache. */
  fresh?: boolean;
}

/** What a file gets when its thumbnail could not be made. */
export const NO_THUMB: Readonly<ThumbResult> = { url: null, duration: 0, mic: "none" };

export interface ExportRequest {
  /** The recording to cut the clip from. */
  path: string;
  start: number;
  end: number;
  /** Output file name, without extension. */
  name: string;
  /** One per audio track in the recording. */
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

/** How far an update of the app has got. */
export type UpdateStatus =
  /** This copy never looks for a release: it runs from source. */
  | { state: "off" }
  /** It has not looked yet. */
  | { state: "unchecked" }
  | { state: "checking" }
  /** It looked, and there is nothing newer. */
  | { state: "current" }
  | { state: "downloading"; version: string }
  /** Downloaded. It goes in when the app is asked to restart for it. */
  | { state: "ready"; version: string }
  /** The check or the download failed, as it does offline. */
  | { state: "failed" };

/** A page the app opens in the browser. */
export type AppLink = "releases" | "issues";

export interface ClippetApi {
  initialConfig: Config;
  /** The version of this copy of the app. */
  version: string;
  /** This copy was built on this machine, and not by the release workflow. A release that replaces it is not the same app. */
  localBuild: boolean;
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
  /**
   * Remembers a recording's selection. `null` forgets it (the whole recording is
   * selected). Resolves once the recording would open with it.
   */
  setTrim: (path: string, trim: Trim | null) => Promise<void>;
  /** Remembers the mix set on a recording, by track. Resolves once the recording would open with it. */
  setMix: (path: string, tracks: TrackSetting[]) => Promise<void>;
  encoder: () => Promise<EncoderInfo>;
  exportClip: (req: ExportRequest) => Promise<ExportResult>;
  cancelExport: () => void;
  onExportProgress: (cb: (p: ExportProgress) => void) => () => void;
  showInFolder: (path: string) => void;
  /**
   * Carries a file out of the window on the drag that has just begun. Call it from
   * `dragstart`, after preventing the page's own drag.
   */
  dragOut: (path: string) => void;
  updateStatus: () => Promise<UpdateStatus>;
  onUpdateStatus: (cb: (status: UpdateStatus) => void) => () => void;
  /** Looks for a newer release now. Does nothing while a check or a download is under way. */
  checkForUpdates: () => void;
  /** Quits, puts the downloaded version in and opens it. Does nothing while an export runs. */
  restartToUpdate: () => void;
  openLink: (link: AppLink) => void;
}
