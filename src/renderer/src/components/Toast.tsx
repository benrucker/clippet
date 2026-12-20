import { useEffect, type JSX } from "react";
import { torn } from "../lib/torn";

export interface ToastData {
  id: number;
  message: string;
  action?: { label: string; run: () => void };
}

export function Toast({ toast, onDone }: { toast: ToastData | null; onDone: () => void }): JSX.Element | null {
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(onDone, 6000);
    return () => clearTimeout(t);
  }, [toast, onDone]);

  if (!toast) return null;
  const tear = torn(`toast${toast.id}`, { left: 5, right: 5, steps: 7 });
  return (
    <div className="toast" key={toast.id} role="status" style={{ clipPath: tear.outer }}>
      <span>{toast.message}</span>
      {toast.action && (
        <button
          type="button"
          onClick={() => {
            toast.action!.run();
            onDone();
          }}
        >
          {toast.action.label}
        </button>
      )}
    </div>
  );
}
