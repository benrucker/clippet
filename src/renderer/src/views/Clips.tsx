import { memo, useLayoutEffect, useRef, useState, type JSX } from 'react';
import type { Clip, Game } from '@shared/types';
import { BackIcon } from '../components/Icons';
import { Thumb } from '../components/Thumb';
import { fileSize, plural, relativeDate, shortTime } from '../lib/format';
import { scrollMemory } from '../lib/nav';
import { torn } from '../lib/torn';

interface Props {
  game: Game;
  heroClip: string | null;
  onBack: () => void;
  onOpen: (clip: Clip) => void;
}

const ClipCard = memo(function ClipCard({
  clip,
  hero,
  onOpen,
}: {
  clip: Clip;
  hero: boolean;
  onOpen: (clip: Clip) => void;
}): JSX.Element {
  return (
    <button type="button" className="card clip-card" onClick={() => onOpen(clip)}>
      <Thumb clip={clip} style={{ viewTransitionName: hero ? 'hero-clip' : undefined }}>
        {(thumb) => (
          <>
            {thumb?.mic === 'silent' && (
              <span className="tag-error" title="The microphone track is silent for the whole clip">
                No mic audio
              </span>
            )}
            {thumb?.duration ? <span className="badge">{shortTime(thumb.duration)}</span> : null}
          </>
        )}
      </Thumb>
      {clip.edited && <span className="stamp">Trimmed</span>}
      <span className="card-body">
        <span className="clip-name">{clip.name}</span>
        <span className="card-meta">
          <span>{relativeDate(clip.mtimeMs)}</span>
          <span>{fileSize(clip.size)}</span>
        </span>
      </span>
    </button>
  );
});

export function Clips({ game, heroClip, onBack, onOpen }: Props): JSX.Element {
  const scroller = useRef<HTMLElement>(null);
  const key = `clips:${game.name}`;
  const tear = torn(`banner:${game.name}`, { bottom: 10, steps: 60 });

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTop = scrollMemory.get(key) ?? 0;
    return () => {
      scrollMemory.set(key, el.scrollTop);
    };
  }, [key]);

  const [hero, setHero] = useState(heroClip);
  const open = (clip: Clip): void => {
    setHero(clip.path);
    onOpen(clip);
  };

  return (
    <main className="view scroll" ref={scroller}>
      <div className="page">
        <header className="banner">
          <Thumb
            clip={game.clips[0]}
            className="thumb-print banner-art"
            style={{ clipPath: tear.outer, viewTransitionName: 'hero-game' }}
          />
          <div className="banner-text">
            <button type="button" className="btn btn-quiet" onClick={onBack}>
              <BackIcon /> Games
            </button>
            <h1>{game.name}</h1>
            <p className="kicker">
              {plural(game.clips.length, 'clip')} · latest {relativeDate(game.latestMs).toLowerCase()}
            </p>
          </div>
        </header>

        <div className="grid grid-clips">
          {game.clips.map((c) => (
            <ClipCard key={c.path} clip={c} hero={c.path === hero} onOpen={open} />
          ))}
        </div>
      </div>
    </main>
  );
}
