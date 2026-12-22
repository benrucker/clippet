import { z } from "zod";
import type { Format } from "./versioned";

// The format of trims.json, and the step from each version it has had to the
// next. docs/saved-data.md has the rules for changing it.

const entrySchema = z.object({ s: z.number(), e: z.number(), m: z.number(), z: z.number() });

/** A selection, in seconds, and the modified time and size of the file it was made on. */
export type Entry = z.infer<typeof entrySchema>;

/** By the recording's path. Never changed in place: a change makes a new one. */
export type Trims = Readonly<Record<string, Entry>>;

export interface Saved {
  /** The key is `clips` because that is what the file has always called it. */
  clips: Trims;
}

export const trimsFormat: Format<Saved> = {
  version: 2,
  steps: {
    // Version 1 was the entries alone, with nowhere to put a version.
    1: (clips) => ({ clips }),
  },
  schema: z.object({
    clips: z
      .record(z.string(), z.unknown())
      .catch({})
      // An entry that does not fit is dropped by itself. Its recording opens untrimmed.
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
