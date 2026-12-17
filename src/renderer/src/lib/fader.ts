import { MAX_DB, MIN_DB } from '@shared/mix';

// Fader travel (0 = bottom, 1 = top) to dB, piecewise linear like a console
// fader: most of the throw is spent where it matters, around unity.
const LAW: [pos: number, db: number][] = [
  [0, MIN_DB],
  [0.1, -48],
  [0.3, -30],
  [0.54, -15],
  [0.8, 0],
  [1, MAX_DB],
];

export function posToDb(pos: number): number {
  const p = Math.min(1, Math.max(0, pos));
  for (let i = 1; i < LAW.length; i++) {
    if (p <= LAW[i][0]) {
      const [p0, d0] = LAW[i - 1];
      const [p1, d1] = LAW[i];
      return d0 + ((p - p0) / (p1 - p0)) * (d1 - d0);
    }
  }
  return MAX_DB;
}

export function dbToPos(db: number): number {
  const d = Math.min(MAX_DB, Math.max(MIN_DB, db));
  for (let i = 1; i < LAW.length; i++) {
    if (d <= LAW[i][1]) {
      const [p0, d0] = LAW[i - 1];
      const [p1, d1] = LAW[i];
      return p0 + ((d - d0) / (d1 - d0)) * (p1 - p0);
    }
  }
  return 1;
}

/** Linear amplitude (1 = full scale) to the same travel, so meters line up with the fader scale. */
export function ampToPos(amp: number): number {
  if (amp <= 0.001) return 0;
  return dbToPos(20 * Math.log10(amp));
}

export function formatDb(db: number): string {
  if (db <= MIN_DB) return '−∞';
  const v = Math.abs(db) < 0.05 ? 0 : db;
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
}

export const FADER_TICKS = [12, 6, 0, -6, -15, -30, -48];
