import { useCallback, useRef, useState } from "react";
import { errorMessage } from "@shared/errors";
import type { ExportRequest, ExportResult } from "@shared/types";
import { api } from "./api";
import { baseName } from "./format";

/** The export the title bar is showing: one that is running, or how the last one ended. */
export type ExportJob = {
  /** Different for every export, so a new one starts its readout afresh. */
  id: number;
  /** The clip that was exported, as its path was when the export began. */
  clip: string;
  game: string;
  /** The file's name without its extension: as asked for, then as saved. */
  name: string;
} & ({ state: "rendering" } | { state: "done"; outputPath: string } | { state: "failed"; error: string });

export interface ExportJobs {
  job: ExportJob | null;
  /** Starts an export. Does nothing while one is running. */
  start: (req: ExportRequest, game: string) => void;
  cancel: () => void;
  /** Clears the result of an export that is over. */
  dismiss: () => void;
}

/**
 * The app's one export. It belongs to the app and not to the editor, so it
 * keeps running while the user moves on to other clips. `onSettled` runs when
 * a render is over, however it ended, before the job says so.
 */
export function useExportJob(onSettled: () => Promise<unknown>): ExportJobs {
  const [job, setJob] = useState<ExportJob | null>(null);
  const running = useRef(false);

  const start = useCallback(
    (req: ExportRequest, game: string) => {
      if (running.current) return;
      running.current = true;
      const base = { id: Date.now(), clip: req.path, game, name: req.name };
      setJob({ ...base, state: "rendering" });
      void (async () => {
        let result: ExportResult;
        try {
          result = await api.exportClip(req);
        } catch (e) {
          result = { ok: false, cancelled: false, error: errorMessage(e) };
        }
        // The library is read again first, so the clip's card is never free to open while it is out of date.
        await onSettled().catch(() => undefined);
        running.current = false;
        if (result.ok)
          setJob({ ...base, name: baseName(result.outputPath), state: "done", outputPath: result.outputPath });
        else setJob(result.cancelled ? null : { ...base, state: "failed", error: result.error });
      })();
    },
    [onSettled],
  );

  const cancel = useCallback(() => api.cancelExport(), []);
  const dismiss = useCallback(() => setJob((j) => (j?.state === "rendering" ? j : null)), []);

  return { job, start, cancel, dismiss };
}
