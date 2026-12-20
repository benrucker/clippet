import type { JSX, ReactNode } from 'react';
import { torn, type Tear } from '../lib/torn';

interface Props {
  /** Picks the rip: the same seed always tears the same way. */
  seed: string;
  tear: Tear;
  className: string;
  children: ReactNode;
}

/** A torn sheet of paper: a bright fibrous core showing around a slightly smaller face. */
export function Sheet({ seed, tear, className, children }: Props): JSX.Element {
  const edge = torn(seed, tear);
  return (
    <div className={`sheet ${className}`}>
      <div className="sheet-core" style={{ clipPath: edge.outer }} />
      <div className="sheet-face" style={{ clipPath: edge.inner }}>
        {children}
      </div>
    </div>
  );
}
