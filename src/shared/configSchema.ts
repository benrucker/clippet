import { z } from "zod";

// What config.json holds. The types the app uses for it are derived from these
// schemas in types.ts, so the check a saved file gets and the shape the code
// expects cannot drift apart.
//
// Every field of the config has a fallback (`catch`), so a value that does not
// fit costs that one setting and not the rest.

export const routeSchema = z.discriminatedUnion("name", [
  z.object({ name: z.literal("games") }),
  /** A game's page, with its recordings and its clips. */
  z.object({ name: z.literal("game"), game: z.string() }),
  /** The editor, open on the recording at this path. */
  z.object({ name: z.literal("editor"), game: z.string(), recording: z.string() }),
  /** The player, open on the clip at this path. */
  z.object({ name: z.literal("clip"), game: z.string(), clip: z.string() }),
]);

export const windowBoundsSchema = z.object({
  width: z.number(),
  height: z.number(),
  x: z.number().optional(),
  y: z.number().optional(),
  maximized: z.boolean().optional(),
});

export const configSchema = z.object({
  clipsDir: z.string().nullable().catch(null),
  route: routeSchema.catch({ name: "games" }),
  /** Fader levels by audio track index; shared by every recording. */
  tracks: z
    // A level that does not fit becomes 0 dB in place, because a track's position is what names it.
    .array(z.object({ db: z.number() }).catch({ db: 0 }))
    .catch([]),
  /**
   * Mono toggles the user set by hand, by track index. Until one is set, the
   * microphone track plays in mono and every other track in stereo.
   */
  monoChoice: z.array(z.boolean().nullable().catch(null)).optional().catch(undefined),
  window: windowBoundsSchema.optional().catch(undefined),
});
