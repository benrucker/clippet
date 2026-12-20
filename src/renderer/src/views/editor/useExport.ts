import { useEffect, useState } from "react";
import { errorMessage } from "@shared/errors";
import { INVALID_NAME_CHARS } from "@shared/fileName";
import type { ClipInfo, EncoderInfo, ExportProgress, ExportResult, TrackSetting, Trim } from "@shared/types";
import { api } from "../../lib/api";
import { baseName } from "../../lib/format";

interface Options {
  clipPath: string;
  info: ClipInfo | null;
  trim: Trim;
  settings: TrackSetting[];
  /** Runs just before the render starts. */
  onStart: () => void;
  onExported: (result: ExportResult & { ok: true }) => void | Promise<void>;
}

export interface Export {
  /** The name as typed. */
  name: string;
  setName: (name: string) => void;
  /** The name the file will get, without its extension. */
  fileName: string;
  /** Why the export cannot start with this name, if it cannot. */
  nameProblem: string | null;
  /** The encoder a render will try first, once known. */
  encoder: EncoderInfo | null;
  /** Set while a render is running. */
  progress: ExportProgress | null;
  /** Why the last render failed, if it did. */
  error: string | null;
  /** The clip is loaded and the name is usable. */
  canSubmit: boolean;
  run: () => Promise<void>;
  cancel: () => void;
}

/** Naming and rendering the export of one clip. */
export function useExport({ clipPath, info, trim, settings, onStart, onExported }: Options): Export {
  const [name, setName] = useState(() => baseName(clipPath));
  const [encoder, setEncoder] = useState<EncoderInfo | null>(null);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void api.encoder().then((e) => live && setEncoder(e));
    return () => {
      live = false;
    };
  }, []);

  const fileName = name.trim();
  const nameProblem = !fileName
    ? "Give the export a name."
    : INVALID_NAME_CHARS.test(fileName)
      ? 'A file name can’t contain < > : " / \\ | ? *'
      : null;
  const canSubmit = info !== null && !nameProblem;

  const run = async (): Promise<void> => {
    if (!info || nameProblem || progress) return;
    onStart();
    setError(null);
    setProgress({ fraction: 0, encoder: encoder?.label ?? "" });
    const off = api.onExportProgress((p) => setProgress(p));
    let result: ExportResult;
    try {
      result = await api.exportClip({
        path: info.path,
        start: trim.start,
        end: trim.end,
        name: fileName,
        tracks: settings,
      });
    } catch (e) {
      result = { ok: false, cancelled: false, error: errorMessage(e) };
    }
    off();
    if (result.ok) {
      await onExported(result);
      return;
    }
    setProgress(null);
    if (!result.cancelled) setError(result.error);
  };

  const cancel = (): void => api.cancelExport();

  return { name, setName, fileName, nameProblem, encoder, progress, error, canSubmit, run, cancel };
}
