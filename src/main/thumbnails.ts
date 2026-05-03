import path from 'node:path';
import fs from 'node:fs/promises';
import { app } from 'electron';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import crypto from 'node:crypto';
import ffmpegPath from 'ffmpeg-static';

const exec = promisify(execFile);

function hashPath(filePath: string): string {
  return crypto.createHash('sha1').update(filePath).digest('hex');
}

let thumbDirPromise: Promise<string> | null = null;
async function thumbDir(): Promise<string> {
  if (!thumbDirPromise) {
    thumbDirPromise = (async () => {
      const dir = path.join(app.getPath('userData'), 'thumbnails');
      await fs.mkdir(dir, { recursive: true });
      return dir;
    })();
  }
  return thumbDirPromise;
}

export async function getThumbnail(filePath: string): Promise<string | null> {
  if (!ffmpegPath) return null;
  const dir = await thumbDir();
  const out = path.join(dir, hashPath(filePath) + '.jpg');
  try {
    await fs.access(out);
    return out;
  } catch {
    // need to generate
  }
  try {
    await exec(ffmpegPath, [
      '-y',
      '-ss', '1',
      '-i', filePath,
      '-vframes', '1',
      '-vf', 'scale=320:-2',
      out,
    ]);
    return out;
  } catch {
    return null;
  }
}
