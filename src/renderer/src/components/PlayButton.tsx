import type { JSX } from "react";
import { PauseIcon, PlayIcon, SpinnerIcon } from "./Icons";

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
