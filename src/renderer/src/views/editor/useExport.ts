import { useEffect, useState } from "react";
import { INVALID_NAME_CHARS } from "@shared/fileName";
import type { EncoderInfo, ExportRequest, RecordingInfo, TrackSetting, Trim } from "@shared/types";
import { api } from "../../lib/api";
import { baseName } from "../../lib/format";

/** An export from this recording that did not finish, so the editor can pick up where it stopped. */
export interface ExportFailure {
  /** The name the export was to have. */
  name: string;
  error: string;
}

interface Options {
  recordingPath: string;
  info: RecordingInfo | null;
  trim: Trim;
  settings: TrackSetting[];
  /** The name of the export that is running, if one is. Another cannot start until it ends. */
  rendering: string | null;
  failure: ExportFailure | null;
  /** Hands the export over to the app, which runs it and leaves the editor. */
  onExport: (req: ExportRequest) => void;
}

export interface Export {
  /** The name as typed. */
  name: string;
  setName: (name: string) => void;
  /** Why the export cannot start with this name, if it cannot. */
  nameProblem: string | null;
  /** The encoder a render will try first, once known. */
  encoder: EncoderInfo | null;
  /** The name of the export this one is waiting behind, if there is one. */
  waitingFor: string | null;
  /** Why the last export from this recording failed, if it did. */
  error: string | null;
  /** The recording is loaded, the name is usable and no other export is running. */
  canSubmit: boolean;
  run: () => void;
}

/** Naming the clip to cut from one recording, and sending the export off. */
export function useExport({ recordingPath, info, trim, settings, rendering, failure, onExport }: Options): Export {
  // A clip starts with its recording's name. The exporter adds a number if a clip already has it.
  const [name, setName] = useState(() => failure?.name ?? baseName(recordingPath));
  const [encoder, setEncoder] = useState<EncoderInfo | null>(null);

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
  const canSubmit = info !== null && !nameProblem && rendering === null;

  const run = (): void => {
    if (!info || !canSubmit) return;
    onExport({ path: info.path, start: trim.start, end: trim.end, name: fileName, tracks: settings });
  };

  return {
    name,
    setName,
    nameProblem,
    encoder,
    waitingFor: rendering,
    error: failure?.error ?? null,
    canSubmit,
    run,
  };
}
