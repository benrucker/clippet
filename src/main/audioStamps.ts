import fs from "node:fs/promises";
import { readAudioStamps } from "@shared/mp4box";
import { fileKey } from "@shared/types";

async function read(file: string): Promise<(Float64Array | null)[]> {
  const handle = await fs.open(file, "r");
  try {
    return await readAudioStamps(async (from, length) => {
      const bytes = new Uint8Array(length);
      const { bytesRead } = await handle.read(bytes, 0, length, from);
      if (bytesRead < length) throw new Error(`Nothing at ${from} + ${length}`);
      return bytes;
    });
  } finally {
    await handle.close();
  }
}

/**
 * The last recording read here, by the file as it was then. One is enough: a
 * stream starts a decoder for each track of the recording that is open, over
 * and over, and each asks for the same file.
 */
let last: { key: string; stamps: Promise<(Float64Array | null)[]> } | null = null;

/**
 * When the packets of each of a recording's audio tracks are stamped, by track.
 * `audioStart` in ffgraph.ts needs them to begin decoding a track partway in.
 *
 * Empty for a file they cannot be read from. Its audio is then decoded from
 * the start of the recording, which places it the same and takes longer.
 */
export async function audioStamps(file: string): Promise<(Float64Array | null)[]> {
  const stat = await fs.stat(file).catch(() => null);
  if (!stat) return [];
  const key = fileKey({ path: file, mtimeMs: stat.mtimeMs, size: stat.size });
  if (last?.key !== key) last = { key, stamps: read(file).catch(() => []) };
  return last.stamps;
}
