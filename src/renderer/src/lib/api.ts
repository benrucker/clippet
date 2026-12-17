import type { Config } from '@shared/types';

export const api = window.clap;

export const mediaUrl = (path: string): string => `clap://media/?p=${encodeURIComponent(path)}`;

export const pcmUrl = (path: string, track: number, channels: number): string =>
  `clap://pcm/?p=${encodeURIComponent(path)}&t=${track}&c=${channels}`;

/** The renderer's copy of the persisted config. Writes go straight through to disk. */
export const config: Config = { ...api.initialConfig };

export function saveConfig(patch: Partial<Config>): void {
  Object.assign(config, patch);
  api.setConfig(patch);
}
