import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { Config } from '@shared/types';

const DEFAULTS: Config = { clipsDir: null, route: { name: 'games' }, tracks: [] };

let config: Config = DEFAULTS;
let timer: NodeJS.Timeout | null = null;

const file = (): string => path.join(app.getPath('userData'), 'config.json');

/** Synchronous on purpose: it is one tiny file and the first paint depends on it. */
export function loadConfig(): Config {
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf-8')) as Partial<Config> & {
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

export function flushConfig(): void {
  if (!timer) return;
  clearTimeout(timer);
  timer = null;
  try {
    const tmp = file() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(config, null, 2));
    fs.renameSync(tmp, file());
  } catch (e) {
    console.error('could not save config', e);
  }
}

export function updateConfig(patch: Partial<Config>): void {
  config = { ...config, ...patch };
  if (timer) clearTimeout(timer);
  timer = setTimeout(flushConfig, 400);
}
