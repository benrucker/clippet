import type { Clip } from '../../../shared/types';

export function GamesView({ clips }: { clips: Clip[] | null }) {
  if (clips === null) return <div className="message">Loading…</div>;
  const byGame = new Map<string, number>();
  for (const c of clips) byGame.set(c.game, (byGame.get(c.game) ?? 0) + 1);
  const games = [...byGame.entries()].sort((a, b) => a[0].localeCompare(b[0]));

  if (games.length === 0)
    return <div className="message">No games found in your folder.</div>;

  return (
    <div className="games-view">
      <h2>Games</h2>
      <ul className="games-list">
        {games.map(([game, count]) => (
          <li key={game} className="games-item">
            <span>{game}</span>
            <span className="muted">{count} clips</span>
          </li>
        ))}
      </ul>
      <p className="muted note">Per-game clip grids land in the next iteration.</p>
    </div>
  );
}
