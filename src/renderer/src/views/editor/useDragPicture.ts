import { useEffect, useRef, type RefObject } from "react";
import type { RecordingInfo } from "@shared/types";
import { openDragPicture, type DragPicture } from "../../lib/dragPicture";

/** The picture shown over the recording's video during a drag, and the canvas it is drawn on. */
export function useDragPicture(
  info: RecordingInfo | null,
  video: RefObject<HTMLVideoElement | null>,
): { dragPicture: RefObject<DragPicture | null>; dragCanvas: RefObject<HTMLCanvasElement | null> } {
  const dragPicture = useRef<DragPicture | null>(null);
  const dragCanvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!info || !dragCanvas.current || !video.current) return;
    const picture = openDragPicture(info.path, dragCanvas.current, video.current);
    dragPicture.current = picture;
    return () => {
      dragPicture.current = null;
      picture.close();
    };
  }, [info, video]);
  return { dragPicture, dragCanvas };
}
