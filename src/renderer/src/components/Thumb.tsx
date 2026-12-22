import { useState, type CSSProperties, type JSX } from "react";
import type { ThumbResult, VideoFile } from "@shared/types";
import { useThumb } from "../lib/thumbs";

interface Props {
  file: VideoFile | undefined;
  className?: string;
  style?: CSSProperties;
  /** Receives the thumbnail's metadata once known (for the duration badge). */
  children?: (thumb: ThumbResult | undefined) => JSX.Element | null;
}

/**
 * A lazily generated thumbnail of a video, over a halftone placeholder.
 *
 * A picture that already exists appears at once. One that had to be made while
 * the placeholder was showing fades in over it.
 */
export function Thumb({ file, className = "", style, children }: Props): JSX.Element {
  const [ref, thumb] = useThumb<HTMLDivElement>(file);
  const [shown, setShown] = useState<string | null>(null);
  const [waited] = useState(() => thumb === undefined);
  const url = thumb?.url ?? null;
  const fades = waited && thumb?.fresh === true;
  return (
    <div ref={ref} className={`thumb ${className}`} style={style}>
      {url && (
        <img
          src={url}
          alt=""
          decoding="async"
          draggable={false}
          className={!fades || shown === url ? "is-loaded" : ""}
          onLoad={fades ? () => setShown(url) : undefined}
        />
      )}
      {children?.(thumb)}
    </div>
  );
}
