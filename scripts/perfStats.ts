// What a performance run makes of its measurements. Nothing here touches the
// app: scripts/perf.ts measures, and these functions say what the numbers mean.

/** How the page painted over a stretch of time. */
export interface FrameStats {
  /** Frames that took more than half as long again as the display takes to refresh. */
  longFrames: number;
  /** The usual frame, in ms. */
  medianMs: number;
}

/** A frame this many times the display's is long: the page missed at least one refresh. */
const LONG = 1.5;

const round = (n: number): number => Math.round(n * 10) / 10;

function median(values: readonly number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1] ?? null;
}

/** `times` is when each frame began, in ms. `displayMs` is how long the display takes to refresh. */
export function frameStats(times: readonly number[], displayMs: number): FrameStats {
  const frames = gaps(times);
  return {
    longFrames: frames.filter((ms) => ms > displayMs * LONG).length,
    medianMs: round(median(frames) ?? 0),
  };
}

/** How far the page's usual frame may be from the display's, as a share of it, before a run cannot be trusted. */
const STEP_TOLERANCE = 0.04;
/** How many long frames a second of doing nothing may hold. More means the machine is busy with something else. */
const REST_LONG_FRAMES = 2;

/**
 * Why the numbers of a run would mean nothing. Out of step: the page is not
 * painting in step with the display, which asleep displays and a covered
 * window both cause. Busy: something else on the machine is taking time.
 */
export interface Unfit {
  kind: "out of step" | "busy";
  says: string;
}

/** Whether the page painted at another pace than the display over a stretch, whatever it was doing. */
export function outOfStep(stats: FrameStats, displayMs: number): Unfit | null {
  if (Math.abs(stats.medianMs - displayMs) <= displayMs * STEP_TOLERANCE) return null;
  return {
    kind: "out of step",
    says: `The page paints every ${stats.medianMs} ms, and the display refreshes every ${round(displayMs)} ms.`,
  };
}

/** What is wrong, if anything, from how the page paints with nothing going on. */
export function restProblem(rest: FrameStats, displayMs: number): Unfit | null {
  const step = outOfStep(rest, displayMs);
  if (step || rest.longFrames <= REST_LONG_FRAMES) return step;
  return { kind: "busy", says: `With nothing going on, ${rest.longFrames} frames in a second ran long.` };
}

/** How one number of a run is judged. */
export interface Rule {
  /** The most it may be, whatever earlier runs made of it. */
  most?: number;
  /** The least it may be. */
  least?: number;
  /**
   * How it is held against earlier runs. It has got worse when it is past the
   * usual by more than `share` of it and by more than `atLeast`, which keeps a
   * small number from failing on a difference of one or two.
   */
  drift?: { better: "lower" | "higher"; share: number; atLeast: number };
}

/** One number a run measured, with how it is judged. */
export interface Reading {
  /** What it is kept under. A run is held against earlier ones by this, so it stays when the label is reworded. */
  id: string;
  /** What it is called in the table. */
  label: string;
  rule: Rule;
  /** `null` when it could not be measured. */
  value: number | null;
}

/** The numbers of a run as they are kept, by id. */
export type Numbers = Record<string, number | null>;

export const numbersOf = (readings: readonly Reading[]): Numbers =>
  Object.fromEntries(readings.map((r) => [r.id, r.value]));

export interface Verdict {
  label: string;
  now: number | null;
  /** The median of the earlier runs that have this number, or `null` when there are too few to go by. */
  usual: number | null;
  /** The number's limit as the table shows it, or nothing. */
  limit: string;
  /** What is wrong with it, if anything. */
  problem: string | null;
}

/** How many earlier runs a number is held against, and the fewest that make a "usual". */
const HISTORY = 5;
const FEWEST = 3;

/**
 * Judges a run. `earlier` holds the numbers of earlier runs, oldest first.
 * Only the last few count, so a change that was meant becomes the usual after
 * a few runs.
 */
export function judge(readings: readonly Reading[], earlier: readonly Numbers[]): Verdict[] {
  return readings.map(({ id, label, rule, value }): Verdict => {
    const before = earlier
      .map((run) => run[id])
      .filter((n): n is number => typeof n === "number")
      .slice(-HISTORY);
    const usual = before.length >= FEWEST ? median(before) : null;
    const limit =
      rule.most !== undefined && rule.least !== undefined
        ? rule.least + "-" + rule.most
        : rule.most !== undefined
          ? `≤ ${rule.most}`
          : rule.least !== undefined
            ? `≥ ${rule.least}`
            : "";
    return { label, now: value, usual, limit, problem: problemWith(rule, value, usual) };
  });
}

function problemWith(rule: Rule, value: number | null, usual: number | null): string | null {
  if (value === null) return "could not be measured";
  if (rule.most !== undefined && value > rule.most) return `over the limit of ${rule.most}`;
  if (rule.least !== undefined && value < rule.least) return `under the limit of ${rule.least}`;
  if (!rule.drift || usual === null) return null;
  const worseBy = rule.drift.better === "lower" ? value - usual : usual - value;
  const worse = worseBy > Math.abs(usual) * rule.drift.share && worseBy > rule.drift.atLeast;
  return worse ? `worse than the usual ${usual}` : null;
}

/** The verdicts as a table, one number a line. */
export function table(verdicts: readonly Verdict[]): string {
  const cell = (text: string | number | null): string => String(text ?? "-").padStart(8);
  const width = Math.max(...verdicts.map((v) => v.label.length));
  const row = (label: string, ...cells: (string | number | null)[]): string =>
    `${label.padEnd(width)}${cells.map(cell).join("")}`;
  return [
    row("", "now", "usual", "limit"),
    ...verdicts.map((v) => `${row(v.label, v.now, v.usual, v.limit)}${v.problem ? `   ${v.problem}` : ""}`),
  ].join("\n");
}

/** Nearest rank. Empty samples must fail a reading, never look instant. */
export function percentile(values: readonly number[], fraction: number): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  const value = sorted[Math.ceil(sorted.length * fraction) - 1];
  return value === undefined ? null : round(value);
}

export function timing(id: string, label: string, value: number | null, floor = 20): Reading {
  return {
    id,
    label: label + " (ms)",
    value: value === null ? null : round(value),
    rule: { drift: { better: "lower", share: 0.3, atLeast: floor } },
  };
}

export function gaps(times: readonly number[]): number[] {
  return times.slice(1).map((t, i) => t - times[i]!);
}

/** Slow scrolling is a result if the display still keeps up at rest. */
export function scrollDecision(
  sweeps: readonly FrameStats[],
  ms: number,
  idle?: Unfit | null,
): "keep" | "recheck" | Unfit {
  if (!sweeps.some((stats) => outOfStep(stats, ms))) return "keep";
  if (idle === undefined) return "recheck";
  return idle ?? "keep";
}

export function scrollStats(phase: "cold" | "warm", frames: number[], ms: number) {
  const stats = frameStats(frames, ms);
  const intervals = gaps(frames);
  const id = "scroll." + phase + ".";
  const label = phase + " scroll ";
  const readings: Reading[] = [
    timing(id + "median", label + "median frame", stats.medianMs, 2),
    timing(id + "p95", label + "frame p95", percentile(intervals, 0.95), 3),
    timing(id + "max", label + "worst frame", percentile(intervals, 1)),
    { id: id + "long", label: label + "long frames", value: stats.longFrames, rule: {} },
    {
      id: id + "longPct",
      label: label + "long frames (%)",
      value: intervals.length ? round((100 * stats.longFrames) / intervals.length) : null,
      rule: { most: 5, drift: { better: "lower", share: 0.5, atLeast: 2 } },
    },
  ];
  return { stats, readings };
}
