import type { JSX } from "react";
import { MAX_NAME_LENGTH } from "@shared/fileName";
import { Sheet } from "../../components/Sheet";
import type { Export } from "./useExport";

/** The name field and Export button beside the mixer. */
export function ExportPanel({ exporter }: { exporter: Export }): JSX.Element {
  const { name, setName, nameProblem, encoder, error, canSubmit, run } = exporter;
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
            if (e.key === "Enter") void run();
            if (e.key === "Escape") e.currentTarget.blur();
          }}
        />
        <span>.mp4</span>
      </div>
      {(nameProblem || error) && <p className="export-error">{nameProblem ?? error}</p>}
      <button type="button" className="btn btn-primary" onClick={() => void run()} disabled={!canSubmit}>
        Export
      </button>
      <p className="export-note">
        {encoder && <span className={`enc${encoder.gpu ? " is-gpu" : ""}`}>{encoder.gpu ? "GPU" : "CPU"}</span>}
        {encoder ? `${encoder.label} · ` : ""}original moves to <b>archived</b>
      </p>
    </section>
  );
}

/** Covers the editor while a render runs. */
export function RenderOverlay({ exporter, seed }: { exporter: Export; seed: string }): JSX.Element | null {
  const { progress, fileName, cancel } = exporter;
  if (!progress) return null;
  return (
    <div className="render" role="dialog" aria-label="Rendering">
      <Sheet seed={`render:${seed}`} tear={{ top: 6, bottom: 8, left: 4, right: 4 }} className="render-sheet">
        <p className="kicker">Rendering · {progress.encoder || "starting"}</p>
        <p className="render-pct">
          {Math.round(progress.fraction * 100)}
          <small>%</small>
        </p>
        <div className="render-bar">
          <i style={{ transform: `scaleX(${Math.min(1, Math.max(0, progress.fraction)).toFixed(4)})` }} />
        </div>
        <p className="render-name">{fileName}.mp4</p>
        <button type="button" className="btn" onClick={() => cancel()}>
          Cancel
        </button>
      </Sheet>
    </div>
  );
}
