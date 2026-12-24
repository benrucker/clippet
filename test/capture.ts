// The real capture the audio tests run on, and how the app reads a file's audio stamps.
// The unit tests' own: the UI tests are loaded another way, which has no `import.meta`.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readAudioStamps } from "../src/shared/mp4box.ts";

/** 60 s of a game with its two audio tracks, the game's and then the microphone's. */
export const CAPTURE = join(import.meta.dirname, "..", "scripts", "fixtures", "deadlock.mp4");

/** When the packets of each of a file's audio tracks are stamped, read as the app reads them. */
export function stampsOf(file: string): Promise<(Float64Array | null)[]> {
  const bytes = new Uint8Array(readFileSync(file));
  return readAudioStamps((from, length) => Promise.resolve(bytes.slice(from, from + length)));
}
