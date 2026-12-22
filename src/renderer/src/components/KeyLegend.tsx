import { useId, type JSX } from "react";
import { KeyboardIcon } from "./Icons";

interface Props {
  /** Also list the keys that set the start and end. Left out in the clip player, which has no selection. */
  trimming?: boolean;
}

interface Row {
  keys: string[];
  does: string;
}

const PLAYBACK: Row[] = [
  { keys: ["Space", "K"], does: "Play / pause" },
  { keys: ["J", "L"], does: "Back / forward 10 s" },
  { keys: ["←", "→"], does: "Back / forward 5 s" },
];
const TRIMMING: Row[] = [{ keys: ["I", "O"], does: "Set start / end" }];

/** A keyboard at the end of the transport. Pointing at it, or tabbing to it, lists the keys `useShortcuts` takes. */
export function KeyLegend({ trimming = false }: Props): JSX.Element {
  const tip = useId();
  const rows = trimming ? [...PLAYBACK, ...TRIMMING] : PLAYBACK;
  return (
    <div className="keys">
      <button type="button" className="keys-btn" aria-label="Keyboard shortcuts" aria-describedby={tip}>
        <KeyboardIcon width={20} height={20} />
      </button>
      <div className="keys-tip" role="tooltip" id={tip}>
        <dl>
          {rows.map((row) => (
            <div key={row.does}>
              <dt>
                {row.keys.map((key) => (
                  <kbd key={key}>{key}</kbd>
                ))}
              </dt>
              <dd>{row.does}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
