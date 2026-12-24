// Dragging a clip out of the window, and the click that must not follow it: docs/library.md.

import assert from "node:assert/strict";
import { test } from "node:test";
import { AT_REST, step, type Happened, type Press } from "../src/renderer/src/lib/dragOutState.ts";

/** What is known once each of `all` has happened, in order. */
const after = (...all: Happened[]): Press => all.reduce((known, happened) => step(known, happened).known, AT_REST);

const PRESSED: Happened = { what: "pressed" };
const DRAG: Happened = { what: "drag began" };
const CLICKED: Happened = { what: "clicked", presses: 1 };
const KEY: Happened = { what: "clicked", presses: 0 };

test("a press that is let go where it began is a click, and drags nothing", () => {
  const pressed = step(AT_REST, PRESSED);
  assert.equal(pressed.drag, false);
  assert.equal(step(pressed.known, CLICKED).click, true);
});

test("a drag hands the file over, and letting go of it is not a click", () => {
  const made = step(after(PRESSED), DRAG);
  assert.equal(made.drag, true);
  // The release reached the page, as it does when the system's drag never took the pointer.
  assert.equal(step(made.known, CLICKED).click, false);
});

test("the press after a drag clicks, whether or not the drag's release was seen", () => {
  assert.equal(step(after(PRESSED, DRAG, PRESSED), CLICKED).click, true);
  assert.equal(step(after(PRESSED, DRAG, CLICKED, PRESSED), CLICKED).click, true);
});

test("a click from the keyboard counts, even straight after a drag whose release was never seen", () => {
  assert.equal(step(AT_REST, KEY).click, true);
  assert.equal(step(after(PRESSED, DRAG), KEY).click, true);
});
