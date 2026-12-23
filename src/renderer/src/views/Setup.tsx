import type { JSX } from "react";
import { FolderIcon } from "../components/Icons";
import { Sheet } from "../components/Sheet";

export function Setup({ onChoose }: { onChoose: () => void }): JSX.Element {
  return (
    <main className="view setup">
      <div className="setup-burst" aria-hidden />
      <Sheet
        seed="setup"
        tear={{ top: 7, bottom: 9, left: 4, right: 5 }}
        className="setup-sheet"
        over={<span className="tape" aria-hidden />}
      >
        <p className="kicker">Mix &amp; trim your ShadowPlay clips</p>
        <h1 className="setup-title">Clippet</h1>
        <p className="setup-copy">
          Point Clippet at the folder where your clips are saved. It expects one subfolder per game, the way ShadowPlay
          lays them out.
        </p>
        <button type="button" className="btn btn-primary" onClick={onChoose}>
          <FolderIcon /> <span>Choose clips folder</span>
        </button>
      </Sheet>
    </main>
  );
}
