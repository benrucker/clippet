import type { JSX } from "react";
import { BackIcon } from "./Icons";

interface Props {
  title: string;
  reason: string;
  /** Where Back goes, as the button says it. */
  back: string;
  onBack: () => void;
}

/** The page shown in place of a video that could not be opened. */
export function CantOpen({ title, reason, back, onBack }: Props): JSX.Element {
  return (
    <main className="view editor-failed">
      <div className="empty">
        <h2>{title}</h2>
        <p>{reason}</p>
        <button type="button" className="btn" onClick={onBack}>
          <BackIcon /> <span>{back}</span>
        </button>
      </div>
    </main>
  );
}
