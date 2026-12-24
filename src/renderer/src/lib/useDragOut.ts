import { useRef, type DragEvent, type MouseEvent } from "react";
import { api } from "./api";
import { AT_REST, step, type Happened, type Step } from "./dragOutState";

interface DragOutProps {
  draggable: true;
  onPointerDown: () => void;
  onDragStart: (e: DragEvent) => void;
  onClickCapture: (e: MouseEvent) => void;
}

/**
 * For a control that stands for a file. Dragging it out of the window carries
 * the file, to be dropped on another program as it could be from its folder.
 * Letting go of the drag does not click the control.
 */
export function useDragOut(file: string): DragOutProps {
  const press = useRef(AT_REST);
  const happened = (what: Happened): Step => {
    const made = step(press.current, what);
    press.current = made.known;
    return made;
  };
  return {
    draggable: true,
    onPointerDown: () => void happened({ what: "pressed" }),
    onDragStart: (e) => {
      // The page's own drag would carry the control's text. The system's carries the file.
      e.preventDefault();
      if (happened({ what: "drag began" }).drag) api.dragOut(file);
    },
    onClickCapture: (e) => {
      if (!happened({ what: "clicked", presses: e.detail }).click) e.stopPropagation();
    },
  };
}
