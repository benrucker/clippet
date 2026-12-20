import fs from "node:fs/promises";
import path from "node:path";
import type { Clip, Game, Library } from "@shared/types";

/** The containers clippet opens, and the type each is served to the player as. */
export const VIDEO_MIME: Record<string, string> = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".mov": "video/mp4",
  ".mkv": "video/x-matroska",
  ".webm": "video/webm",
};
export const ARCHIVE_DIR = "archived";

const isVideo = (name: string): boolean => Object.hasOwn(VIDEO_MIME, path.extname(name).toLowerCase());

/** True when `p` is strictly inside `root`. */
export function isInside(root: string | null, p: string): boolean {
  if (!root) return false;
  const rel = path.relative(root, p);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

async function scanGame(root: string, name: string): Promise<Game | null> {
  const dir = path.join(root, name);
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  const files = entries.filter((e) => e.isFile() && !e.name.startsWith(".") && isVideo(e.name));
  if (!files.length) return null;

  const archived = new Set<string>();
  if (entries.some((e) => e.isDirectory() && e.name.toLowerCase() === ARCHIVE_DIR)) {
    try {
      for (const f of await fs.readdir(path.join(dir, ARCHIVE_DIR))) archived.add(f.toLowerCase());
    } catch {
      /* unreadable archive folder: nothing is marked as edited */
    }
  }

  const clips = (
    await Promise.all(
      files.map(async (f): Promise<Clip | null> => {
        const p = path.join(dir, f.name);
        try {
          const st = await fs.stat(p);
          return {
            path: p,
            name: path.basename(f.name, path.extname(f.name)),
            mtimeMs: st.mtimeMs,
            size: st.size,
            edited: archived.has(f.name.toLowerCase()),
          };
        } catch {
          return null;
        }
      }),
    )
  ).filter((c): c is Clip => c !== null);
  clips.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const latest = clips[0];
  if (!latest) return null;
  return { name, clips, latestMs: latest.mtimeMs };
}

export async function scanLibrary(root: string): Promise<Library> {
  const entries = await fs.readdir(root, { withFileTypes: true });
  const dirs = entries.filter(
    (e) => e.isDirectory() && !e.name.startsWith(".") && e.name.toLowerCase() !== ARCHIVE_DIR,
  );
  const games = (await Promise.all(dirs.map((d) => scanGame(root, d.name)))).filter((g): g is Game => g !== null);
  games.sort((a, b) => b.latestMs - a.latestMs);
  return { root, games };
}
