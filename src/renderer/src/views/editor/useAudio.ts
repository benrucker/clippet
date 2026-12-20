import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { ClipInfo, TrackSetting } from "@shared/types";
import { pcmUrl } from "@shared/urls";
import { api } from "../../lib/api";
import { ClipTooLongError, Mixer } from "../../lib/mixer";
import { rememberTrack, resolveTrackSettings, type TrackPrefs } from "../../lib/trackPrefs";

// What is remembered about the mix, for the session. It lives outside the hook
// because the editor is rebuilt for every clip and each one starts from here.
let prefs: TrackPrefs = { tracks: api.initialConfig.tracks, monoChoice: api.initialConfig.monoChoice };

export interface Audio {
  /** The preview mixer, once this clip's audio has started loading into it. */
  mixer: RefObject<Mixer | null>;
  settings: TrackSetting[];
  /** Set when the preview cannot play this clip's audio. The settings still apply to the export. */
  note: string | undefined;
  change: (track: number, patch: Partial<TrackSetting>) => void;
}

/** The clip's audio: the preview mixer and the per-track settings that drive it. */
export function useAudio(info: ClipInfo | null, video: RefObject<HTMLVideoElement | null>): Audio {
  const mixer = useRef<Mixer | null>(null);
  const [note, setNote] = useState<string | undefined>();

  const remembered = useMemo(() => (info ? resolveTrackSettings(info.audio, prefs) : []), [info]);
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
      m.load(
        info.audio.map((a) => pcmUrl(info.path, a.index, a.channels)),
        info.duration,
        latest.current,
      );
      loaded = mixer.current = m;
      // The picture may already be playing by the time the audio engine is up.
      const v = video.current;
      if (v && !v.paused && v.readyState >= 3) m.play(v.currentTime);
    };
    // Whether the engine would not start or the clip would not load, the mix still applies to the export.
    start().catch((e: unknown) => {
      if (!live) return;
      setNote(
        e instanceof ClipTooLongError
          ? "This clip is too long to preview its audio. The mix below still applies to the export."
          : "Audio preview is unavailable. The mix below still applies to the export.",
      );
    });
    return () => {
      live = false;
      loaded?.unload();
      mixer.current = null;
    };
  }, [info, video]);

  const change = useCallback((track: number, patch: Partial<TrackSetting>) => {
    const current = latest.current[track];
    if (!current) return;
    const setting = { ...current, ...patch };
    const next = latest.current.slice();
    next[track] = setting;
    latest.current = next;
    setChanged(next);
    mixer.current?.setTrack(track, setting);
    prefs = rememberTrack(prefs, track, patch);
    api.setConfig(prefs);
  }, []);

  return { mixer, settings, note, change };
}
