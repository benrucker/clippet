import { useEffect } from "react";

interface Actions {
  /** Jump by this many seconds from where the playhead is. */
  skip: (seconds: number) => void;
  toggle: () => void;
  /** Left out where there is no selection to set, as in the clip player. */
  markIn?: () => void;
  markOut?: () => void;
}

const isTyping = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);

/** A dialog that is open has the keys to itself, so Space presses its button and does not play the video behind. */
const inDialog = (t: EventTarget | null): boolean => t instanceof Element && t.closest("dialog") !== null;

/** The keyboard shortcuts of the editor and the clip player. Pass actions that keep their identity, or the listeners are re-attached on every render. */
export function useShortcuts({ skip, toggle, markIn, markOut }: Actions): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target) || inDialog(e.target)) return;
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
          if (markIn) markIn();
          else handled = false;
          break;
        case "o":
          if (markOut) markOut();
          else handled = false;
          break;
        default:
          handled = false;
      }
      if (handled) e.preventDefault();
    };
    // Space must not also "click" whichever button happens to hold focus.
    const onKeyUp = (e: KeyboardEvent): void => {
      if (e.key === " " && !isTyping(e.target) && !inDialog(e.target)) e.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [skip, toggle, markIn, markOut]);
}
