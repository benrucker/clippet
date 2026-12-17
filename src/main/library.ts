import fs from 'node:fs/promises';
import path from 'node:path';
import type { Clip, Game, Library } from '@shared/types';

const VIDEO_EXT = new Set(['.mp4', '.mkv', '.mov', '.webm', '.m4v']);
export const ARCHIVE_DIR = 'archived';

/** True when `p` is strictly inside `root`. Guards every path the renderer hands us. */
export function isInside(root: string | null, p: string): boolean {
  if (!root) return false;
  const rel = path.relative(root, p);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

async function scanGame(root: string, name: string): Promise<Game | null> {
  const dir = path.join(root, name);
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  const files = entries.filter(
    (e) => e.isFile() && !e.name.startsWith('.') && VIDEO_EXT.has(path.extname(e.name).toLowerCase()),
  );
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
          const ext = path.extname(f.name);
          return {
            path: p,
            name: f.name.slice(0, f.name.length - ext.length),
            ext,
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
  if (!clips.length) return null;

  clips.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return { name, dir, clips, latestMs: clips[0].mtimeMs };
}

export async function scanLibrary(root: string): Promise<Library> {
  const entries = await fs.readdir(root, { withFileTypes: true });
  const dirs = entries.filter(
    (e) => e.isDirectory() && !e.name.startsWith('.') && e.name.toLowerCase() !== ARCHIVE_DIR,
  );
  const games = (await Promise.all(dirs.map((d) => scanGame(root, d.name)))).filter(
    (g): g is Game => g !== null,
  );
  games.sort((a, b) => b.latestMs - a.latestMs);
  return { root, games };
}
