import fs from 'node:fs';
import type { Config } from '@shared/types';
import { jsonWriter, userFile } from './jsonFile';
import { isInside } from './library';

const FILE = 'config.json';
const DEFAULTS: Config = { clipsDir: null, route: { name: 'games' }, tracks: [] };

let config: Config = DEFAULTS;
const writer = jsonWriter(FILE, () => JSON.stringify(config, null, 2));

/** Synchronous on purpose: it is one tiny file and the first paint depends on it. */
export function loadConfig(): Config {
  try {
    const raw = JSON.parse(fs.readFileSync(userFile(FILE), 'utf-8')) as Partial<Config> & {
      clipsFolder?: string;
    };
    config = {
      ...DEFAULTS,
      ...raw,
      // `clipsFolder` is what the first version of the app called it.
      clipsDir: raw.clipsDir ?? raw.clipsFolder ?? null,
      tracks: Array.isArray(raw.tracks) ? raw.tracks : [],
    };
    delete (config as { clipsFolder?: string }).clipsFolder;
  } catch {
    config = DEFAULTS;
  }
  return config;
}

export function getConfig(): Config {
  return config;
}

/** True for a path inside the clips folder. Every path the renderer hands over is checked with this. */
export function isClipPath(file: unknown): file is string {
  return typeof file === 'string' && isInside(config.clipsDir, file);
}

export function updateConfig(patch: Partial<Config>): void {
  config = { ...config, ...patch };
  writer.schedule();
}

export const flushConfig = writer.flush;
