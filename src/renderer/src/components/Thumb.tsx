import { useState, type CSSProperties, type JSX } from "react";
import type { Clip, ThumbResult } from "@shared/types";
import { useThumb } from "../lib/thumbs";

interface Props {
  clip: Clip | undefined;
  className?: string;
  style?: CSSProperties;
  /** Receives the thumbnail's metadata once known (for the duration badge). */
  children?: (thumb: ThumbResult | undefined) => JSX.Element | null;
}

/** A lazily generated clip thumbnail that fades in over a halftone placeholder. */
export function Thumb({ clip, className = "", style, children }: Props): JSX.Element {
  const [ref, thumb] = useThumb<HTMLDivElement>(clip);
  const [shown, setShown] = useState<string | null>(null);
  const url = thumb?.url ?? null;
  return (
    <div ref={ref} className={`thumb ${className}`} style={style}>
      {url && (
        <img
          src={url}
          alt=""
          decoding="async"
          draggable={false}
          className={shown === url ? "is-loaded" : ""}
          onLoad={() => setShown(url)}
        />
      )}
      {children?.(thumb)}
    </div>
  );
}
