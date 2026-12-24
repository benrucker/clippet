import { z } from "zod";
import { effectsSchema } from "@shared/configSchema";
import type { Format } from "./versioned";

// The format of trims.json, and the step from each version it has had to the
// next. docs/saved-data.md has the rules for changing it.

// A part that does not fit is forgotten by itself, and the entry keeps the others.
const entrySchema = z.object({
  m: z.number(),
  z: z.number(),
  s: z.number().optional().catch(undefined),
  e: z.number().optional().catch(undefined),
  db: z.array(z.number()).optional().catch(undefined),
  mono: z.array(z.boolean()).optional().catch(undefined),
  fx: z.array(effectsSchema).optional().catch(undefined),
});

/**
 * What is remembered of a recording, and the modified time and size of the file
 * it was remembered of. `s` and `e` are its selection in seconds, when it is
 * trimmed. `db`, `mono` and `fx` are its mix, once that has been changed: its
 * fader levels, its mono toggles and its effects, by track.
 */
export type Entry = z.infer<typeof entrySchema>;

/** By the recording's path. Never changed in place: a change makes a new one. */
export type Entries = Readonly<Record<string, Entry>>;

export interface Saved {
  /** The key is `clips` because that is what the file has always called it. */
  clips: Entries;
}

export const trimsFormat: Format<Saved> = {
  version: 3,
  steps: {
    // Version 1 was the entries alone, with nowhere to put a version.
    1: (clips) => ({ clips }),
    // Every entry of version 2 held a selection and no levels. They fit as they are.
    2: (old) => old,
  },
  schema: z.object({
    clips: z
      .record(z.string(), z.unknown())
      .catch({})
      // An entry that does not say which file it is of is dropped by itself. Its recording opens untrimmed, with its game's mix.
      .transform((all) => {
        const clips: Record<string, Entry> = {};
        for (const [clip, saved] of Object.entries(all)) {
          const entry = entrySchema.safeParse(saved);
          if (entry.success) clips[clip] = entry.data;
        }
        return clips;
      }),
  }),
  fallback: () => ({ clips: {} }),
};
