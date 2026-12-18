import { memo, useLayoutEffect, useRef, useState, type JSX } from 'react';
import type { Game, Library } from '@shared/types';
import { FolderIcon } from '../components/Icons';
import { Thumb } from '../components/Thumb';
import { plural, relativeDate } from '../lib/format';
import { scrollMemory } from '../lib/nav';
import { useClipCheck } from '../lib/thumbs';
import { torn } from '../lib/torn';

interface Props {
  lib: Library | null;
  root: string;
  heroGame: string | null;
  onOpen: (game: Game) => void;
  onChooseFolder: () => void;
}

const GameCard = memo(function GameCard({
  game,
  hero,
  onOpen,
}: {
  game: Game;
  hero: boolean;
  onOpen: (game: Game) => void;
}): JSX.Element {
  const tear = torn(game.name, { bottom: 7 });
  return (
    <button type="button" className="card game-card" onClick={() => onOpen(game)}>
      <Thumb
        clip={game.clips[0]}
        className="thumb-print"
        style={{ clipPath: tear.outer, viewTransitionName: hero ? 'hero-game' : undefined }}
      />
      <span className="card-body">
        <span className="card-title">{game.name}</span>
        <span className="card-meta">
          <span>{plural(game.clips.length, 'clip')}</span>
          <span>{relativeDate(game.latestMs)}</span>
        </span>
      </span>
    </button>
  );
});

export function Games({ lib, root, heroGame, onOpen, onChooseFolder }: Props): JSX.Element {
  const scroller = useRef<HTMLElement>(null);
  const games = lib?.games ?? [];
  const total = games.reduce((n, g) => n + g.clips.length, 0);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTop = scrollMemory.get('games') ?? 0;
    return () => {
      scrollMemory.set('games', el.scrollTop);
    };
  }, []);

  // The newest clip of all says whether the microphone is being recorded right now.
  const latestGame = games[0];
  const micDown = useClipCheck(latestGame?.clips[0])?.mic === 'silent';

  // Committed before the transition snapshots the page, so the clicked card is the one that morphs.
  const [hero, setHero] = useState(heroGame);
  const open = (game: Game): void => {
    setHero(game.name);
    onOpen(game);
  };

  return (
    <main className="view scroll" ref={scroller}>
      <div className="page">
        <header className="page-head">
          <div className="headline">
            <span className="headline-burst" aria-hidden />
            <h1>Games</h1>
          </div>
          <div className="page-head-side">
            <p className="kicker">
              {plural(games.length, 'game')} · {plural(total, 'clip')}
            </p>
            <button type="button" className="chip" onClick={onChooseFolder} title="Change clips folder">
              <FolderIcon />
              <span className="chip-path">{root}</span>
            </button>
          </div>
        </header>

        {micDown && latestGame && (
          <div className="notice" role="alert">
            <span className="notice-mark" aria-hidden>
              !
            </span>
            <p>
              <b>Your mic might not be recording.</b> The latest clip ({latestGame.name},{' '}
              {relativeDate(latestGame.latestMs).toLowerCase()}) has no microphone audio.
            </p>
            <button type="button" className="btn" onClick={() => open(latestGame)}>
              Show clip
            </button>
          </div>
        )}

        {lib && games.length === 0 ? (
          <div className="empty">
            <h2>Nothing here yet</h2>
            <p>
              No game folders with clips were found in <b>{root}</b>. clippet looks for video files one folder
              deep.
            </p>
            <button type="button" className="btn" onClick={onChooseFolder}>
              <FolderIcon /> Choose another folder
            </button>
          </div>
        ) : (
          <div className="grid grid-games">
            {games.map((g) => (
              <GameCard key={g.name} game={g} hero={g.name === hero} onOpen={open} />
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
