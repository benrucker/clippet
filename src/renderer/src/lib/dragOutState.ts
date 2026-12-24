// What a press on a control whose file can be dragged out of the window has
// done so far, and whether the click that follows it counts. Nothing here
// changes what it is given. useDragOut.ts keeps what is known and carries the
// decisions out.

/** What is known of the press under way. */
export interface Press {
  /** It has dragged the file out. */
  dragged: boolean;
}

export type Happened =
  /** The pointer went down on the control. */
  | { what: "pressed" }
  /** The pointer moved far enough, with the button held, to begin a drag. */
  | { what: "drag began" }
  /** A click reached the control. `presses` is the click's own count of them, which is 0 from the keyboard. */
  | { what: "clicked"; presses: number };

export interface Step {
  known: Press;
  /** Hand the file to the system to be dragged. */
  drag: boolean;
  /** The click is one: let the control act on it. */
  click: boolean;
}

/** Before anything has been pressed. */
export const AT_REST: Press = { dragged: false };

/**
 * Letting go of a drag is not a click on the control. The system may keep the
 * release to itself or pass it on, so a drag is forgotten at the next press and
 * not at a click. A click from the keyboard is never the end of a drag.
 */
export function step(known: Press, happened: Happened): Step {
  switch (happened.what) {
    case "pressed":
      return { known: AT_REST, drag: false, click: false };
    case "drag began":
      return { known: { dragged: true }, drag: true, click: false };
    case "clicked":
      return { known, drag: false, click: !known.dragged || happened.presses === 0 };
  }
}
