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

/** Fader levels by audio track index. */
const levelsSchema = z
  // A level that does not fit becomes 0 dB in place, because a track's position is what names it.
  .array(z.object({ db: z.number() }).catch({ db: 0 }))
  .catch([]);

/** Mono toggles by audio track index. `null` is a position that has none remembered. */
const monoSchema = z.array(z.boolean().nullable().catch(null));

/**
 * The effects switched in on one track, each under its own name. An effect the
 * track does not have, or has nothing remembered for, is left out. A new effect
 * is a new optional key here, which needs no new version of a saved file.
 */
export const effectsSchema = z.object({
  /** The Dehum filter, which only the microphone's track has. */
  dehum: z.boolean().optional().catch(undefined),
});

/** Effects by audio track index. `null` is a position that has none remembered. */
const effectsListSchema = z.array(effectsSchema.nullable().catch(null));

// The mix is a recording's fader levels, its mono toggles and its effects. A
// change to any is remembered three times over: for the recording, with its
// selection in trims.json, and here for the recording's game and as the last
// one set anywhere. A recording opens with the first of those it has.
export const configSchema = z.object({
  clipsDir: z.string().nullable().catch(null),
  route: routeSchema.catch({ name: "games" }),
  /** The fader levels of the mix last set on any recording. */
  tracks: levelsSchema,
  /**
   * The mono toggles of the mix last set on any recording. Where none is
   * remembered at all, the microphone track plays in mono and every other
   * track in stereo.
   */
  monoChoice: monoSchema.optional().catch(undefined),
  /** The effects of the mix last set on any recording. Where none is remembered for a track, it has none switched in. */
  effectsChoice: effectsListSchema.optional().catch(undefined),
  /** The fader levels of the mix last set on a recording of each game, by the game's name. */
  gameTracks: z.record(z.string(), levelsSchema).optional().catch(undefined),
  /** The mono toggles of the mix last set on a recording of each game, by the game's name. */
  gameMonoChoice: z.record(z.string(), monoSchema.catch([])).optional().catch(undefined),
  /** The effects of the mix last set on a recording of each game, by the game's name. */
  gameEffectsChoice: z.record(z.string(), effectsListSchema.catch([])).optional().catch(undefined),
  window: windowBoundsSchema.optional().catch(undefined),
});
