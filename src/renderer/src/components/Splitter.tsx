import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

type Props = {
  left: ReactNode;
  right: ReactNode;
  defaultPercent?: number;
  minPercent?: number;
  storageKey?: string;
};

export function Splitter({
  left,
  right,
  defaultPercent = 50,
  minPercent = 20,
  storageKey,
}: Props) {
  const [percent, setPercent] = useState<number>(() => {
    if (storageKey && typeof window !== 'undefined') {
      const raw = window.localStorage.getItem(storageKey);
      const parsed = raw === null ? NaN : Number.parseFloat(raw);
      if (Number.isFinite(parsed)) return clamp(parsed, minPercent, 100 - minPercent);
    }
    return clamp(defaultPercent, minPercent, 100 - minPercent);
  });

  const containerRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!draggingRef.current || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const next = clamp(
        ((e.clientX - rect.left) / rect.width) * 100,
        minPercent,
        100 - minPercent,
      );
      setPercent(next);
    };
    const onUp = () => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [minPercent]);

  useEffect(() => {
    if (!storageKey) return;
    window.localStorage.setItem(storageKey, percent.toFixed(2));
  }, [percent, storageKey]);

  const startDrag = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    draggingRef.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, []);

  return (
    <div ref={containerRef} className="splitter">
      <div className="splitter-pane" style={{ width: `${percent}%` }}>
        {left}
      </div>
      <div
        className="splitter-divider"
        role="separator"
        aria-orientation="vertical"
        onMouseDown={startDrag}
      />
      <div className="splitter-pane splitter-pane-flex">{right}</div>
    </div>
  );
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}
