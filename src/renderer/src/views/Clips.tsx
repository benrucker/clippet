import { memo, useCallback, useState, type JSX } from "react";
import type { Clip, Game } from "@shared/types";
import { BackIcon } from "../components/Icons";
import { Thumb } from "../components/Thumb";
import { fileSize, plural, relativeDate, shortTime } from "../lib/format";
import { useScrollMemory } from "../lib/nav";
import { torn } from "../lib/torn";

interface Props {
  game: Game;
  heroClip: string | null;
  /** The clip being exported, if it is one of this game's. It cannot be opened until the render is over. */
  renderingClip: string | null;
  onBack: () => void;
  onOpen: (game: Game, clip: Clip) => void;
}

const ClipCard = memo(function ClipCard({
  clip,
  hero,
  rendering,
  onOpen,
}: {
  clip: Clip;
  hero: boolean;
  rendering: boolean;
  onOpen: (clip: Clip) => void;
}): JSX.Element {
  return (
    <button
      type="button"
      className={`card clip-card${rendering ? " is-rendering" : ""}`}
      onClick={() => onOpen(clip)}
      disabled={rendering}
    >
      <span className="card-face">
        <Thumb clip={clip} style={{ viewTransitionName: hero ? "hero-clip" : undefined }}>
          {(thumb) => (
            <>
              {thumb?.mic === "silent" && (
                <span className="tag-error" title="The microphone track is silent for the whole clip">
                  No mic audio
                </span>
              )}
              {thumb?.duration ? <span className="badge">{shortTime(thumb.duration)}</span> : null}
            </>
          )}
        </Thumb>
        {rendering ? (
          <span className="stamp stamp-ink">Rendering</span>
        ) : (
          clip.edited && <span className="stamp">Trimmed</span>
        )}
        <span className="card-body">
          <span className="clip-name">{clip.name}</span>
          <span className="card-meta">
            <span>{relativeDate(clip.mtimeMs)}</span>
            <span>{fileSize(clip.size)}</span>
          </span>
        </span>
      </span>
    </button>
  );
});

export function Clips({ game, heroClip, renderingClip, onBack, onOpen }: Props): JSX.Element {
  const scroller = useScrollMemory<HTMLElement>(`clips:${game.name}`);
  const tear = torn(`banner:${game.name}`, { bottom: 10, steps: 60 });

  // Committed before the transition snapshots the page, so the clicked card is the one that morphs.
  const [hero, setHero] = useState(heroClip);
  const open = useCallback(
    (clip: Clip): void => {
      setHero(clip.path);
      onOpen(game, clip);
    },
    [game, onOpen],
  );

  return (
    <main className="view scroll" ref={scroller}>
      <div className="page">
        <header className="banner">
          <Thumb
            clip={game.clips[0]}
            className="thumb-print banner-art"
            style={{ clipPath: tear.outer, viewTransitionName: "hero-game" }}
          />
          <div className="banner-text">
            <button type="button" className="btn btn-quiet" onClick={onBack}>
              <BackIcon /> Games
            </button>
            <h1>{game.name}</h1>
            <p className="kicker">
              {plural(game.clips.length, "clip")} · latest {relativeDate(game.latestMs).toLowerCase()}
            </p>
          </div>
        </header>

        <div className="grid grid-clips">
          {game.clips.map((c) => (
            <ClipCard key={c.path} clip={c} hero={c.path === hero} rendering={c.path === renderingClip} onOpen={open} />
          ))}
        </div>
      </div>
    </main>
  );
}
