import path from "node:path";
import { app } from "electron";
import { writeAtomic } from "./versioned";

export const userFile = (name: string): string => path.join(app.getPath("userData"), name);

export interface JsonWriter {
  /** Save shortly; a burst of changes settles into one write. */
  schedule: () => void;
  /** Write a scheduled save now. Does nothing when none is waiting. */
  flush: () => void;
}

/** Saves a small JSON file in the app's data folder. */
export function jsonWriter(name: string, serialize: () => string): JsonWriter {
  let timer: NodeJS.Timeout | null = null;

  const flush = (): void => {
    if (!timer) return;
    clearTimeout(timer);
    timer = null;
    try {
      writeAtomic(userFile(name), serialize());
    } catch (e) {
      console.error(`could not save ${name}`, e);
    }
  };

  const schedule = (): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(flush, 400);
  };

  return { schedule, flush };
}
