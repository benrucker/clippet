import path from 'node:path';
import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import ffprobeStatic from 'ffprobe-static';
import type { Clip, RenameResult } from '../shared/types';

const exec = promisify(execFile);

const VIDEO_EXTENSIONS = new Set(['.mp4', '.mkv', '.mov', '.avi', '.webm', '.m4v']);

async function countAudioTracks(filePath: string): Promise<number> {
  try {
    const { stdout } = await exec(ffprobeStatic.path, [
      '-v', 'error',
      '-select_streams', 'a',
      '-show_entries', 'stream=index',
      '-of', 'csv=p=0',
      filePath,
    ]);
    return stdout.trim().split('\n').filter(Boolean).length;
  } catch {
    return 0;
  }
}

export async function listClips(rootFolder: string): Promise<Clip[]> {
  let games: string[];
  try {
    const entries = await fs.readdir(rootFolder, { withFileTypes: true });
    games = entries
      .filter((e) => e.isDirectory() && e.name !== 'archived')
      .map((e) => e.name);
  } catch {
    return [];
  }

  const clips: Clip[] = [];
  for (const game of games) {
    const gameDir = path.join(rootFolder, game);
    let files: string[];
    try {
      files = (await fs.readdir(gameDir)).filter((f) =>
        VIDEO_EXTENSIONS.has(path.extname(f).toLowerCase()),
      );
    } catch {
      continue;
    }
    for (const file of files) {
      const filePath = path.join(gameDir, file);
      try {
        const stat = await fs.stat(filePath);
        const tracks = await countAudioTracks(filePath);
        clips.push({
          id: filePath,
          filePath,
          title: path.basename(file, path.extname(file)),
          game,
          recordedAt: stat.mtime.toISOString(),
          audioTracks: tracks,
          unmixed: tracks > 1,
        });
      } catch {
        // skip unreadable files
      }
    }
  }
  clips.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  return clips;
}

export async function renameClip(
  filePath: string,
  newTitle: string,
): Promise<RenameResult> {
  const dir = path.dirname(filePath);
  const ext = path.extname(filePath);
  const sanitized = newTitle.replace(/[\\/:*?"<>|]/g, '_').trim();
  if (!sanitized) return { ok: false, error: 'Title cannot be empty' };
  const newPath = path.join(dir, sanitized + ext);
  if (newPath === filePath) return { ok: true, newPath };
  try {
    await fs.access(newPath);
    return { ok: false, error: 'A clip with that title already exists' };
  } catch {
    // free, proceed
  }
  try {
    await fs.rename(filePath, newPath);
    return { ok: true, newPath };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}
