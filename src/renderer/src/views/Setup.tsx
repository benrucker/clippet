import type { JSX } from 'react';
import { FolderIcon } from '../components/Icons';
import { torn } from '../lib/torn';

export function Setup({ onChoose }: { onChoose: () => void }): JSX.Element {
  const tear = torn('setup', { top: 7, bottom: 9, left: 4, right: 5 });
  return (
    <main className="view setup">
      <div className="setup-burst" aria-hidden />
      <div className="sheet setup-sheet">
        <div className="sheet-core" style={{ clipPath: tear.outer }} />
        <div className="sheet-face" style={{ clipPath: tear.inner }}>
          <span className="tape" aria-hidden />
          <p className="kicker">Mix &amp; trim your ShadowPlay clips</p>
          <h1 className="setup-title">clippet</h1>
          <p className="setup-copy">
            Point clippet at the folder where your clips are saved. It expects one subfolder per game, the way
            ShadowPlay lays them out.
          </p>
          <button type="button" className="btn btn-primary" onClick={onChoose}>
            <FolderIcon /> Choose clips folder
          </button>
        </div>
      </div>
    </main>
  );
}
