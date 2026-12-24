import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { RecordingInfo, TrackSetting } from "@shared/types";
import { pcmUrl } from "@shared/urls";
import { api } from "../../lib/api";
import { Mixer, type AudioFallback } from "../../lib/mixer";
import { rememberMix, resolveTrackSettings, type TrackPrefs } from "../../lib/trackPrefs";
import { useSettledWrite } from "../../lib/useSettledWrite";

// What is remembered about the mix beyond one recording, for the session. It lives outside
// the hook because the editor is rebuilt for every recording and each one starts from here.
let prefs: TrackPrefs = {
  tracks: api.initialConfig.tracks,
  monoChoice: api.initialConfig.monoChoice,
  effectsChoice: api.initialConfig.effectsChoice,
  gameTracks: api.initialConfig.gameTracks,
  gameMonoChoice: api.initialConfig.gameMonoChoice,
  gameEffectsChoice: api.initialConfig.gameEffectsChoice,
};

export interface Audio {
  /** The preview mixer, once this recording's audio has started loading into it. */
  mixer: RefObject<Mixer | null>;
  settings: TrackSetting[];
  /** Set when the preview is not playing this recording's audio the usual way. */
  fallback: AudioFallback | undefined;
  change: (track: number, patch: Partial<TrackSetting>) => void;
}

/** The audio of a recording of `game`: the preview mixer and the per-track settings that drive it. */
export function useAudio(info: RecordingInfo | null, video: RefObject<HTMLVideoElement | null>, game: string): Audio {
  const mixer = useRef<Mixer | null>(null);
  const [fallback, setFallback] = useState<AudioFallback | undefined>();

  const remembered = useMemo(() => (info ? resolveTrackSettings(info.audio, prefs, game, info) : []), [info, game]);
  const [changed, setChanged] = useState<TrackSetting[] | null>(null);
  const settings = changed ?? remembered;
  const latest = useRef(settings);
  useLayoutEffect(() => {
    latest.current = settings;
  }, [settings]);

  useEffect(() => {
    if (!info || info.audio.length === 0) return;
    let live = true;
    let loaded: Mixer | null = null;
    const start = async (): Promise<void> => {
      const m = await Mixer.get();
      if (!live) return;
      const v = video.current;
      m.load(
        info.audio.map((a) => (from: number) => pcmUrl(info.path, a.index, a.channels, from)),
        info.duration,
        latest.current,
        v?.currentTime,
      );
      loaded = mixer.current = m;
      if (m.streamed) setFallback("streamed");
      // The picture may already be playing by the time the audio engine is up.
      if (v && !v.paused && v.readyState >= 3) m.play(v.currentTime);
    };
    // Without the engine there is still the video's own audio.
    start().catch(() => {
      if (live) setFallback("video");
    });
    return () => {
      live = false;
      loaded?.unload();
      mixer.current = null;
    };
  }, [info, video]);

  // The recording's own mix. A fader drag settles into one write.
  const { schedule: saveMix } = useSettledWrite(() => {
    if (info) void api.setMix(info.path, latest.current);
  });

  const change = useCallback(
    (track: number, patch: Partial<TrackSetting>) => {
      const current = latest.current[track];
      if (!current) return;
      // A fader held against its end, or in the notch at 0 dB, reports moves that change nothing.
      const keys = Object.keys(patch) as (keyof TrackSetting)[];
      if (keys.every((key) => patch[key] === current[key])) return;
      const setting = { ...current, ...patch };
      const next = latest.current.slice();
      next[track] = setting;
      latest.current = next;
      setChanged(next);
      mixer.current?.setTrack(track, setting);
      // The mix as it is now, for the recording, for its game and as the last one set anywhere.
      saveMix();
      prefs = rememberMix(prefs, game, next);
      api.setConfig(prefs);
    },
    [game, saveMix],
  );

  return { mixer, settings, fallback, change };
}
