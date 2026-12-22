import { useEffect, useState, type JSX } from "react";
import type { ExportProgress } from "@shared/types";
import { api } from "../lib/api";
import type { ExportJob } from "../lib/useExportJob";
import { CloseIcon } from "./Icons";

interface Props {
  job: ExportJob | null;
  /** The recording of a failed export is still in the library, so it can be opened again. */
  canOpen: boolean;
  onCancel: () => void;
  onDismiss: () => void;
  onOpen: () => void;
}

/**
 * How far the running render is. It listens for itself, so a step of progress
 * re-renders these few elements and not the page under the title bar. Hovering
 * it names the clip that is rendering, and the encoder.
 */
function Meter({ name }: { name: string }): JSX.Element {
  const [progress, setProgress] = useState<ExportProgress>({ fraction: 0, encoder: "" });
  useEffect(() => api.onExportProgress(setProgress), []);
  const fraction = Math.min(1, Math.max(0, progress.fraction));
  const percent = Math.round(fraction * 100);
  return (
    <span className="job-meter" title={`${name}.mp4${progress.encoder ? `, with ${progress.encoder}` : ""}`}>
      <span className="job-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <i style={{ transform: `scaleX(${fraction.toFixed(4)})` }} />
      </span>
      <span className="job-pct">{percent}%</span>
    </span>
  );
}

const STATE_LABEL: Record<ExportJob["state"], string> = { rendering: "Rendering", done: "Saved", failed: "Failed" };

/** The title bar's account of the export: its progress while it runs, then how it ended. */
export function ExportReadout({ job, canOpen, onCancel, onDismiss, onOpen }: Props): JSX.Element | null {
  if (!job) return null;
  return (
    <div className={`job is-${job.state}`} role="status" key={`${job.id}:${job.state}`}>
      <span className="job-state">{STATE_LABEL[job.state]}</span>
      {/* A running render goes without its name, to leave the breadcrumbs room beside it. */}
      {job.state !== "rendering" && <span className="job-name">{job.name}.mp4</span>}
      {job.state === "rendering" && (
        <>
          <Meter name={job.name} />
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        </>
      )}
      {job.state === "done" && (
        <button type="button" onClick={() => api.showInFolder(job.outputPath)}>
          Show in folder
        </button>
      )}
      {job.state === "failed" && (
        <>
          <span className="job-error" title={job.error}>
            {job.error}
          </span>
          {canOpen && (
            <button type="button" onClick={onOpen}>
              Open recording
            </button>
          )}
        </>
      )}
      {job.state !== "rendering" && (
        <button type="button" className="job-x" onClick={onDismiss} title="Dismiss" aria-label="Dismiss">
          <CloseIcon width={12} height={12} />
        </button>
      )}
    </div>
  );
}
