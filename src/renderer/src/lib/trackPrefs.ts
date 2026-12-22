import {
  DEFAULT_TRACK,
  type AudioTrackInfo,
  type RecordingInfo,
  type RendererConfig,
  type TrackSetting,
} from "@shared/types";

// What is remembered of the mix beyond one recording. The mix is the fader
// levels and the mono toggles. A change to either is remembered three times
// over: for its recording, for the recording's game, and as the last mix set
// anywhere. A recording opens with the first of those it has.

export type TrackPrefs = Pick<RendererConfig, "tracks" | "monoChoice" | "gameTracks" | "gameMonoChoice">;

/** The mix last set on the recording itself, once it has been changed. */
type Own = Pick<RecordingInfo, "levels" | "mono">;

/** What each of a recording's tracks starts at, given what is remembered. */
export function resolveTrackSettings(
  audio: AudioTrackInfo[],
  prefs: TrackPrefs,
  game: string,
  own: Own = {},
): TrackSetting[] {
  const gameLevels = prefs.gameTracks?.[game];
  const gameMono = prefs.gameMonoChoice?.[game];
  return audio.map((track, i) => ({
    db: own.levels?.[i] ?? gameLevels?.[i]?.db ?? prefs.tracks[i]?.db ?? DEFAULT_TRACK.db,
    // The microphone records on one side only, so it plays in mono where no mix is remembered.
    mono: own.mono?.[i] ?? gameMono?.[i] ?? prefs.monoChoice?.[i] ?? track.mic,
  }));
}

/** `old` with `now` in the positions it has. A position past them keeps what it had, or is `blank`. */
const over = <T>(old: readonly T[] | undefined, now: readonly T[], blank: T): T[] =>
  Array.from({ length: Math.max(old?.length ?? 0, now.length) }, (_, i) => now[i] ?? old?.[i] ?? blank);

/**
 * `prefs` once a fader or a mono toggle has been changed on a recording of
 * `game`, which left the recording's mix at `settings`. Its game takes that
 * mix, and so does every game that has none of its own yet.
 */
export function rememberMix(prefs: TrackPrefs, game: string, settings: readonly TrackSetting[]): TrackPrefs {
  const levels = settings.map((s) => ({ db: s.db }));
  const mono = settings.map((s) => s.mono);
  return {
    tracks: over(prefs.tracks, levels, { db: DEFAULT_TRACK.db }),
    monoChoice: over(prefs.monoChoice, mono, null),
    gameTracks: { ...prefs.gameTracks, [game]: over(prefs.gameTracks?.[game], levels, { db: DEFAULT_TRACK.db }) },
    gameMonoChoice: { ...prefs.gameMonoChoice, [game]: over(prefs.gameMonoChoice?.[game], mono, null) },
  };
}
