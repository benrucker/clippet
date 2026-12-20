import { useEffect, type RefObject } from "react";

interface Actions {
  /** Jump by this many seconds from where the playhead is. */
  skip: (seconds: number) => void;
  toggle: () => void;
  markIn: () => void;
  markOut: () => void;
  /** Keys do nothing while this is true. */
  busy: RefObject<boolean>;
}

const isTyping = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);

/** The editor's keyboard shortcuts. Pass actions that keep their identity, or the listeners are re-attached on every render. */
export function useShortcuts({ skip, toggle, markIn, markOut, busy }: Actions): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target) || busy.current) return;
      let handled = true;
      switch (e.key.length === 1 ? e.key.toLowerCase() : e.key) {
        case "j":
          skip(-10);
          break;
        case "l":
          skip(10);
          break;
        case "ArrowLeft":
          skip(-5);
          break;
        case "ArrowRight":
          skip(5);
          break;
        case "k":
        case " ":
          if (!e.repeat) toggle();
          break;
        case "i":
          markIn();
          break;
        case "o":
          markOut();
          break;
        default:
          handled = false;
      }
      if (handled) e.preventDefault();
    };
    // Space must not also "click" whichever button happens to hold focus.
    const onKeyUp = (e: KeyboardEvent): void => {
      if (e.key === " " && !isTyping(e.target)) e.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [skip, toggle, markIn, markOut, busy]);
}
