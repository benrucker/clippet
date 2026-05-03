export type TabValue = 'all' | 'games';

export function Tabs({
  value,
  onChange,
}: {
  value: TabValue;
  onChange: (t: TabValue) => void;
}) {
  return (
    <div className="tabs" role="tablist">
      <button
        role="tab"
        aria-selected={value === 'all'}
        className={'tab' + (value === 'all' ? ' active' : '')}
        onClick={() => onChange('all')}
      >
        All clips
      </button>
      <button
        role="tab"
        aria-selected={value === 'games'}
        className={'tab' + (value === 'games' ? ' active' : '')}
        onClick={() => onChange('games')}
      >
        Games
      </button>
    </div>
  );
}
