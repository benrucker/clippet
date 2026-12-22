import fs from "node:fs";
import path from "node:path";
import { app } from "electron";
import { isRecord, writeAtomic } from "./versioned";

export const userFile = (name: string): string => path.join(app.getPath("userData"), name);

export interface JsonWriter {
  /** Save shortly; a burst of changes settles into one write. */
  schedule: () => void;
  /** Write a scheduled save now. Does nothing when none is waiting. */
  flush: () => void;
}

interface WriterOptions {
  /**
   * Save this often, in ms, while changes keep coming, and not once they have
   * stopped. For a file whose changes can keep coming for minutes.
   */
  every?: number;
}

/** Saves a small JSON file in the app's data folder. */
export function jsonWriter(name: string, serialize: () => string, { every }: WriterOptions = {}): JsonWriter {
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
    if (timer && every !== undefined) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(flush, every ?? 400);
  };

  return { schedule, flush };
}

/**
 * Answers that were costly to work out, by key, kept as one JSON file in the
 * app's data folder. The file can be deleted at any time: it is read once, and
 * a file that is missing or broken reads as empty.
 */
export interface JsonCache<V> {
  get: (key: string) => V | undefined;
  set: (key: string, value: V) => void;
  /** Drops every entry `keep` turns down, and returns the keys of those it dropped. */
  keepOnly: (keep: (key: string, value: V) => boolean) => string[];
  /** Write what has changed now. For when the app quits. */
  flush: () => void;
}

/**
 * A cache is the one kind of saved data that is changed in place, because
 * copying thousands of entries for every new one would cost more than it is
 * worth. Its entries are reached only through what this returns.
 */
export function jsonCache<V>(name: string, options?: WriterOptions): JsonCache<V> {
  let entries: Map<string, V> | null = null;

  const load = (): Map<string, V> => {
    if (entries) return entries;
    try {
      const raw: unknown = JSON.parse(fs.readFileSync(userFile(name), "utf-8"));
      entries = new Map(isRecord(raw) ? (Object.entries(raw) as [string, V][]) : []);
    } catch {
      entries = new Map();
    }
    return entries;
  };

  const writer = jsonWriter(name, () => JSON.stringify(Object.fromEntries(load())), options);

  return {
    get: (key) => load().get(key),
    set(key, value) {
      load().set(key, value);
      writer.schedule();
    },
    keepOnly(keep) {
      const all = load();
      const dropped = [...all].filter(([key, value]) => !keep(key, value)).map(([key]) => key);
      for (const key of dropped) all.delete(key);
      if (dropped.length > 0) writer.schedule();
      return dropped;
    },
    flush: writer.flush,
  };
}
