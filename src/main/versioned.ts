import fs from "node:fs";
import path from "node:path";
import type { z } from "zod";

// A saved file carries the version of its format. A build reads every version
// up to its own: it upgrades an older file one version at a time, checks the
// result and saves it in the current format, so the rest of the app only ever
// sees the current shape. A file this build cannot use is renamed, never
// overwritten. docs/saved-data.md has the rules.

/** Upgrades a file's contents by one version. The `version` field is not part of what it takes or returns. */
export type Step = (old: Record<string, unknown>) => Record<string, unknown>;

export interface Format<T extends object> {
  /** The version this build writes. A file with no `version` is version 1. */
  version: number;
  /** `steps[n]` turns version n into version n + 1. A step that has shipped never changes. */
  steps: Readonly<Record<number, Step>>;
  /**
   * Checks the upgraded contents and drops what it does not know. A field that
   * can fall back by itself should, so one bad value does not cost the others.
   */
  schema: z.ZodType<T>;
  /** What a missing or broken file loads as, and one from a newer build. */
  fallback: () => T;
  /** Spaces of indentation in the saved file. */
  indent?: number;
}

export function serialize<T extends object>(format: Format<T>, value: T): string {
  return JSON.stringify({ version: format.version, ...value }, null, format.indent);
}

/** Writes to a temporary file that then replaces the real one, so a crash mid-write cannot leave it half written. */
export function writeAtomic(file: string, text: string): void {
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

/** `config.json` with the label `v1` is `config.v1.json`. */
function sibling(file: string, label: string): string {
  const { dir, name, ext } = path.parse(file);
  return path.join(dir, `${name}.${label}${ext}`);
}

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The contents of `file` in the current format. An older file is upgraded and saved again on the way. */
export function loadVersioned<T extends object>(file: string, format: Format<T>): T {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf-8");
  } catch {
    // Nothing has been saved yet.
    return format.fallback();
  }

  /** Moves the file out of the way, so the next save does not destroy something a person or another build could still use. */
  const setAside = (label: string, why: string): T => {
    const aside = sibling(file, label);
    try {
      fs.renameSync(file, aside);
      console.error(`${file} ${why}. It is kept as ${path.basename(aside)}.`);
    } catch (e) {
      console.error(`${file} ${why}, and could not be moved aside`, e);
    }
    return format.fallback();
  };

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return setAside("broken", "is not JSON");
  }
  if (!isRecord(raw)) return setAside("broken", "does not hold an object");

  const { version = 1, ...saved } = raw;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    return setAside("broken", "has a version that is not a whole number");
  }
  if (version > format.version) {
    return setAside(`v${version}`, `is version ${version}, and this build reads up to ${format.version}`);
  }

  let body = saved;
  if (version < format.version) {
    try {
      // The file as it was, in case an upgrade turns out to be wrong.
      fs.copyFileSync(file, sibling(file, `v${version}`));
      for (let v = version; v < format.version; v++) {
        const step = format.steps[v];
        if (!step) throw new Error(`no step from version ${v}`);
        body = step(body);
      }
    } catch (e) {
      console.error(e);
      return setAside("broken", `could not be upgraded from version ${version}`);
    }
  }

  const checked = format.schema.safeParse(body);
  if (!checked.success) return setAside("broken", "does not have the expected shape");

  if (version < format.version) {
    try {
      writeAtomic(file, serialize(format, checked.data));
    } catch (e) {
      // The next save writes the current format anyway.
      console.error(`could not save the upgraded ${file}`, e);
    }
  }
  return checked.data;
}
