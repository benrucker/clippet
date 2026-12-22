import type { Dirent } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { fileKey, type Clip, type ClipOrigin, type Game, type Library, type VideoFile } from "@shared/types";
import { keepOrigins, originOf } from "./origins";

/** The containers Clippet opens, and the type each is served to the player as. */
export const VIDEO_MIME: Record<string, string> = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".mov": "video/mp4",
  ".mkv": "video/x-matroska",
  ".webm": "video/webm",
};
/** The folder inside each game's folder that its clips are exported to. */
export const CLIPS_DIR = "clips";

const isVideo = (name: string): boolean => Object.hasOwn(VIDEO_MIME, path.extname(name).toLowerCase());

/** True when `p` is strictly inside `root`. */
export function isInside(root: string | null, p: string): boolean {
  if (!root) return false;
  const rel = path.relative(root, p);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

/** The video files among `entries`, which were read from `dir`. Most recent first, then by name. */
async function videos(dir: string, entries: Dirent[]): Promise<VideoFile[]> {
  const files = entries.filter((e) => e.isFile() && !e.name.startsWith(".") && isVideo(e.name));
  const found = (
    await Promise.all(
      files.map(async (f): Promise<VideoFile | null> => {
        const p = path.join(dir, f.name);
        try {
          const st = await fs.stat(p);
          return { path: p, name: path.basename(f.name, path.extname(f.name)), mtimeMs: st.mtimeMs, size: st.size };
        } catch {
          return null;
        }
      }),
    )
  ).filter((v): v is VideoFile => v !== null);
  // Clips cut from one recording share its time, so the name settles their order.
  return found.sort((a, b) => b.mtimeMs - a.mtimeMs || a.name.localeCompare(b.name));
}

/** The files in a game's `clips` folder, each with where its own tags say it came from. */
async function scanClips(dir: string): Promise<[VideoFile, ClipOrigin][]> {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files = await videos(dir, entries);
  return Promise.all(files.map(async (f): Promise<[VideoFile, ClipOrigin]> => [f, await originOf(f)]));
}

async function scanGame(root: string, name: string): Promise<Game | null> {
  const dir = path.join(root, name);
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  const clipsFolder = entries.find((e) => e.isDirectory() && e.name.toLowerCase() === CLIPS_DIR);
  const [recordings, cut] = await Promise.all([
    videos(dir, entries),
    clipsFolder ? scanClips(path.join(dir, clipsFolder.name)) : [],
  ]);
  // A clip names its recording by file name, and the two sit in the same game's
  // folder. Windows does not tell file names apart by case, so neither does the match.
  const byName = new Map(recordings.map((r) => [path.basename(r.path).toLowerCase(), r.path]));
  const clips = cut.map(([f, { source, range }]): Clip => ({
    path: f.path,
    name: f.name,
    mtimeMs: f.mtimeMs,
    size: f.size,
    source,
    range,
    recording: source === null ? null : (byName.get(source.toLowerCase()) ?? null),
  }));
  const latest = recordings[0] ?? clips[0];
  if (!latest) return null;
  return { name, recordings, clips, latestMs: latest.mtimeMs };
}

export async function scanLibrary(root: string): Promise<Library> {
  const entries = await fs.readdir(root, { withFileTypes: true });
  const dirs = entries.filter((e) => e.isDirectory() && !e.name.startsWith("."));
  const games = (await Promise.all(dirs.map((d) => scanGame(root, d.name)))).filter((g): g is Game => g !== null);
  games.sort((a, b) => b.latestMs - a.latestMs);
  const seen = new Set(games.flatMap((g) => g.clips.map(fileKey)));
  keepOrigins(seen, (file) => isInside(root, file));
  return { root, games };
}
