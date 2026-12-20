import { DEFAULT_TRACK, type AudioTrackInfo, type RendererConfig, type TrackSetting } from '@shared/types';

// Mixer settings are remembered per track position and shared by every clip.

export type TrackPrefs = Pick<RendererConfig, 'tracks' | 'monoChoice'>;

/** What each of a clip's tracks starts at, given what is remembered. */
export function resolveTrackSettings(audio: AudioTrackInfo[], prefs: TrackPrefs): TrackSetting[] {
  return audio.map((track, i) => ({
    db: prefs.tracks[i]?.db ?? DEFAULT_TRACK.db,
    // The microphone records on one side only, so it plays in mono until the
    // user has chosen otherwise for that track.
    mono: prefs.monoChoice?.[i] ?? track.mic,
  }));
}

/** `prefs` with one change to the track at `index` remembered. Other positions keep what they had. */
export function rememberTrack(prefs: TrackPrefs, index: number, change: Partial<TrackSetting>): TrackPrefs {
  // Rebuilt from the levels alone: entries saved by earlier versions also carry a `mono` that nothing reads.
  const tracks = Array.from({ length: Math.max(prefs.tracks.length, index + 1) }, (_, i) => ({
    db: prefs.tracks[i]?.db ?? DEFAULT_TRACK.db,
  }));
  if (change.db !== undefined) tracks[index] = { db: change.db };
  if (change.mono === undefined) return { ...prefs, tracks };

  const monoChoice = (prefs.monoChoice ?? []).slice();
  for (let i = 0; i < index; i++) monoChoice[i] ??= null;
  monoChoice[index] = change.mono;
  return { tracks, monoChoice };
}
