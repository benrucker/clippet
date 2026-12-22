import { api } from "./api";

/**
 * For a control that opens a recording in the editor. The recording is read when the control is
 * pointed at or focused, which is before it is clicked, so the page turns at the click and does
 * not wait for the read.
 */
export function readAhead(recording: string): { onPointerEnter: () => void; onFocus: () => void } {
  const read = (): void => void api.probe(recording);
  return { onPointerEnter: read, onFocus: read };
}
