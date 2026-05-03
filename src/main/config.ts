import { app } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';

type Config = { clipsFolder?: string };

function configPath(): string {
  return path.join(app.getPath('userData'), 'config.json');
}

export async function getConfig(): Promise<Config> {
  try {
    const data = await fs.readFile(configPath(), 'utf-8');
    return JSON.parse(data) as Config;
  } catch {
    return {};
  }
}

export async function setConfig(update: Partial<Config>): Promise<void> {
  const current = await getConfig();
  const next = { ...current, ...update };
  await fs.writeFile(configPath(), JSON.stringify(next, null, 2));
}
