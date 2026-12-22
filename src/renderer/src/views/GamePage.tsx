import { memo, useCallback, useMemo, useState, type JSX } from "react";
import type { Clip, Game, Recording, VideoFile } from "@shared/types";
import { BackIcon, FolderIcon } from "../components/Icons";
import { Thumb } from "../components/Thumb";
import { api } from "../lib/api";
import { baseName, fileSize, plural, rangeText, relativeDate, shortTime } from "../lib/format";
import { useScrollMemory } from "../lib/nav";
import { torn } from "../lib/torn";

type Tab = "recordings" | "clips";

/** What a game's page was showing when it was left. */
interface Left {
  tab: Tab;
  uncutOnly: boolean;
}

/** By game, for as long as the app is open, so coming back to a page finds it as it was. */
const leftAs = new Map<string, Left>();
const FRESH: Left = { tab: "recordings", uncutOnly: false };

interface Props {
  game: Game;
  /** The recording or clip that was last open, so its card can land under the picture. */
  lastOpened: string | null;
  /** The recording a clip is being cut from right now, if it is one of this game's. */
  renderingRecording: string | null;
  onBack: () => void;
  onOpen: (game: string, recording: Recording) => void;
  /** Plays a clip. */
  onOpenClip: (game: string, clip: Clip) => void;
}

/** The lines under a card's picture: the file's name, when it was recorded and how big it is. */
function CardCaption({ file }: { file: VideoFile }): JSX.Element {
  return (
    <>
      <span className="clip-name">{file.name}</span>
      <span className="card-meta">
        <span>{relativeDate(file.mtimeMs)}</span>
        <span>{fileSize(file.size)}</span>
      </span>
    </>
  );
}

const RecordingCard = memo(function RecordingCard({
  recording,
  clips,
  hero,
  rendering,
  onOpen,
}: {
  recording: Recording;
  /** How many clips have been cut from it. */
  clips: number;
  hero: boolean;
  rendering: boolean;
  onOpen: (recording: Recording) => void;
}): JSX.Element {
  return (
    <button type="button" className="card clip-card" onClick={() => onOpen(recording)}>
      <span className="card-face">
        <Thumb file={recording} style={{ viewTransitionName: hero ? "hero-clip" : undefined }}>
          {(thumb) => (
            <>
              {rendering ? (
                <span className="tag tag-live">Rendering</span>
              ) : (
                clips > 0 && <span className="tag">{plural(clips, "clip")}</span>
              )}
              {thumb?.mic === "silent" && (
                <span className="tag tag-error" title="The microphone track is silent for the whole recording">
                  No mic audio
                </span>
              )}
              {thumb?.duration ? <span className="badge">{shortTime(thumb.duration)}</span> : null}
            </>
          )}
        </Thumb>
        <span className="card-body">
          <CardCaption file={recording} />
        </span>
      </span>
    </button>
  );
});

const ClipCard = memo(function ClipCard({
  clip,
  hero,
  onOpen,
}: {
  clip: Clip;
  hero: boolean;
  onOpen: (clip: Clip) => void;
}): JSX.Element {
  const part = clip.range && rangeText(clip.range);
  const hint = clip.recording
    ? `Cut from ${baseName(clip.recording)}`
    : "The recording this was cut from is not in the game's folder";
  return (
    <div className="clip-cell">
      <button type="button" className="card clip-card" onClick={() => onOpen(clip)} title={hint}>
        <span className="card-face">
          <Thumb file={clip} style={{ viewTransitionName: hero ? "hero-clip" : undefined }}>
            {(thumb) => (thumb?.duration ? <span className="badge">{shortTime(thumb.duration)}</span> : null)}
          </Thumb>
          <span className="card-body">
            <CardCaption file={clip} />
            {/* Said only when there is something to say: the part it holds, or that its recording is gone. */}
            {(part || !clip.recording) && (
              <span className="card-meta clip-origin">
                <span>{clip.recording ? `Cut ${part}` : "No recording"}</span>
              </span>
            )}
          </span>
        </span>
      </button>
      <button
        type="button"
        className="card-tool"
        onClick={() => api.showInFolder(clip.path)}
        title="Show in folder"
        aria-label={`Show ${clip.name} in its folder`}
      >
        <FolderIcon width={14} height={14} />
      </button>
    </div>
  );
});

export function GamePage({ game, lastOpened, renderingRecording, onBack, onOpen, onOpenClip }: Props): JSX.Element {
  const [{ tab, uncutOnly }, setShown] = useState(() => leftAs.get(game.name) ?? FRESH);
  // Committed before the transition snapshots the page, so the clicked card is the one that morphs.
  const [hero, setHero] = useState(lastOpened);
  const scroller = useScrollMemory<HTMLElement>(`game:${game.name}:${tab}`);
  const tear = torn(`banner:${game.name}`, { bottom: 10, steps: 60 });

  const remember = useCallback(
    (patch: Partial<Left>): void => {
      const next = { ...(leftAs.get(game.name) ?? FRESH), ...patch };
      leftAs.set(game.name, next);
      setShown(next);
    },
    [game.name],
  );

  /** How many clips each recording has been cut into, by its path. */
  const cutInto = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { recording } of game.clips) {
      if (recording) counts.set(recording, (counts.get(recording) ?? 0) + 1);
    }
    return counts;
  }, [game]);
  const uncut = useMemo(() => game.recordings.filter((r) => !cutInto.has(r.path)), [game, cutInto]);
  const recordings = uncutOnly ? uncut : game.recordings;

  const openRecording = useCallback(
    (recording: Recording): void => {
      setHero(recording.path);
      onOpen(game.name, recording);
    },
    [game.name, onOpen],
  );
  const openClip = useCallback(
    (clip: Clip): void => {
      setHero(clip.path);
      onOpenClip(game.name, clip);
    },
    [game.name, onOpenClip],
  );

  return (
    <main className="view scroll" ref={scroller}>
      <div className="page">
        <header className="banner">
          <Thumb
            file={game.recordings[0] ?? game.clips[0]}
            className="thumb-print banner-art"
            style={{ clipPath: tear.outer, viewTransitionName: "hero-game" }}
          />
          <div className="banner-text">
            <button type="button" className="btn btn-quiet" onClick={onBack}>
              <BackIcon /> Games
            </button>
            <h1>{game.name}</h1>
            <p className="kicker">
              {plural(game.recordings.length, "recording")} · {plural(game.clips.length, "clip")} · latest{" "}
              {relativeDate(game.latestMs).toLowerCase()}
            </p>
          </div>
        </header>

        <div className="tabs">
          <div className="tabs-list" role="tablist" aria-label="What to show">
            <button
              type="button"
              role="tab"
              className="tab"
              aria-selected={tab === "recordings"}
              onClick={() => remember({ tab: "recordings" })}
            >
              Recordings <small>{game.recordings.length.toLocaleString()}</small>
            </button>
            <button
              type="button"
              role="tab"
              className="tab"
              aria-selected={tab === "clips"}
              onClick={() => remember({ tab: "clips" })}
            >
              Clips <small>{game.clips.length.toLocaleString()}</small>
            </button>
          </div>
          {/* Offered once it would hide something: until a clip is cut, every recording is uncut. */}
          {tab === "recordings" && cutInto.size > 0 && (
            <div className="seg" role="group" aria-label="Which recordings to show">
              <button type="button" aria-pressed={!uncutOnly} onClick={() => remember({ uncutOnly: false })}>
                All
              </button>
              <button
                type="button"
                aria-pressed={uncutOnly}
                onClick={() => remember({ uncutOnly: true })}
                title="Only the recordings no clip has been cut from"
              >
                Uncut <small>{uncut.length.toLocaleString()}</small>
              </button>
            </div>
          )}
        </div>

        {tab === "recordings" ? (
          recordings.length > 0 ? (
            <div className="grid grid-clips">
              {recordings.map((r) => (
                <RecordingCard
                  key={r.path}
                  recording={r}
                  clips={cutInto.get(r.path) ?? 0}
                  hero={r.path === hero}
                  rendering={r.path === renderingRecording}
                  onOpen={openRecording}
                />
              ))}
            </div>
          ) : game.recordings.length > 0 ? (
            <div className="empty empty-tab">
              <h2>All cut</h2>
              <p>Every recording of this game has a clip cut from it.</p>
            </div>
          ) : (
            <div className="empty empty-tab">
              <h2>No recordings</h2>
              <p>This game’s folder has clips in it, and none of the recordings they were cut from.</p>
            </div>
          )
        ) : game.clips.length > 0 ? (
          <div className="grid grid-clips">
            {game.clips.map((c) => (
              <ClipCard key={c.path} clip={c} hero={c.path === hero} onOpen={openClip} />
            ))}
          </div>
        ) : (
          <div className="empty empty-tab">
            <h2>No clips yet</h2>
            <p>
              Open a recording, pick the part to keep and export it. The clip is saved in the <b>clips</b> folder inside
              this game’s folder, and the recording stays as it is.
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
