import type { JSX } from "react";
import { FromStartIcon, PauseIcon, PlayIcon, SpinnerIcon } from "./Icons";

interface Props {
  playing: boolean;
  /** Playing, but the picture is being held until the audio there has loaded. */
  waiting?: boolean;
  disabled: boolean;
  onToggle: () => void;
}

export function PlayButton({ playing, waiting = false, disabled, onToggle }: Props): JSX.Element {
  const Icon = waiting ? SpinnerIcon : playing ? PauseIcon : PlayIcon;
  return (
    <button
      type="button"
      className="play"
      onClick={onToggle}
      disabled={disabled}
      title="Play / pause (K)"
      aria-busy={waiting}
    >
      <Icon width={20} height={20} />
    </button>
  );
}

interface FromStartProps {
  /** What it plays from the start of, for the tooltip: "the selection", or "the clip". */
  of: string;
  disabled: boolean;
  onPlay: () => void;
}

/** Sits beside the play button, and plays from the start whatever the playhead is doing. */
export function PlayFromStartButton({ of, disabled, onPlay }: FromStartProps): JSX.Element {
  return (
    <button
      type="button"
      className="btn play-start"
      onClick={onPlay}
      disabled={disabled}
      aria-label="Play from start"
      title={`Play from the start of ${of}`}
    >
      <FromStartIcon />
    </button>
  );
}
