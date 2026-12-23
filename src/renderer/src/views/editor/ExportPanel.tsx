import type { JSX } from "react";
import { MAX_NAME_LENGTH } from "@shared/fileName";
import type { Export } from "./useExport";

/** The name field and Export button beside the mixer. */
export function ExportPanel({ exporter }: { exporter: Export }): JSX.Element {
  const { name, setName, nameProblem, encoder, waitingFor, error, canSubmit, run } = exporter;
  // Said only when it changes what the button will do.
  const note = waitingFor
    ? `Waiting for ${waitingFor}.mp4 to finish rendering.`
    : encoder && !encoder.gpu
      ? "No GPU encoder was found, so this renders on the CPU. It will be slow."
      : null;
  return (
    <section className="export">
      <label htmlFor="export-name">Export as</label>
      <div className={`field${nameProblem ? " is-invalid" : ""}`}>
        <input
          id="export-name"
          value={name}
          spellCheck={false}
          autoComplete="off"
          maxLength={MAX_NAME_LENGTH}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") run();
            if (e.key === "Escape") e.currentTarget.blur();
          }}
        />
        <span>.mp4</span>
      </div>
      {(nameProblem || error) && <p className="export-error">{nameProblem ?? error}</p>}
      <button type="button" className="btn btn-primary" onClick={run} disabled={!canSubmit}>
        <span>Export</span>
      </button>
      {note && <p className="export-note">{note}</p>}
    </section>
  );
}
