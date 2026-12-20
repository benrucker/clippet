// Torn-paper edges as clip-path polygons. Pure geometry: no SVG filters, so a
// torn element costs the compositor nothing more than a rectangle would.

export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Tear {
  /** Tear depth in px per edge; 0 or omitted leaves the edge straight. */
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
  /** Points per torn edge. */
  steps?: number;
}

type Side = "top" | "right" | "bottom" | "left";

function point(side: Side, t: number, depth: number): string {
  const along = `${(t * 100).toFixed(2)}%`;
  const d = depth.toFixed(1);
  switch (side) {
    case "top":
      return `${along} ${d}px`;
    case "right":
      return `calc(100% - ${d}px) ${along}`;
    case "bottom":
      return `${(100 - t * 100).toFixed(2)}% calc(100% - ${d}px)`;
    case "left":
      return `${d}px ${(100 - t * 100).toFixed(2)}%`;
  }
}

const cache = new Map<string, { outer: string; inner: string }>();

/**
 * Two nested polygons for the same rip. Paint `outer` in bright paper-white and
 * `inner` in the sheet colour on top: the sliver between them reads as the
 * fibrous core that shows when paper is torn rather than cut.
 */
export function torn(seed: string | number, tear: Tear): { outer: string; inner: string } {
  const key = `${seed}|${tear.top ?? 0}|${tear.right ?? 0}|${tear.bottom ?? 0}|${tear.left ?? 0}|${tear.steps ?? 0}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const rand = rng(typeof seed === "number" ? seed : hash(seed));
  const outer: string[] = [];
  const inner: string[] = [];
  for (const side of ["top", "right", "bottom", "left"] as Side[]) {
    const amp = tear[side] ?? 0;
    if (!amp) {
      for (const t of [0, 1]) {
        outer.push(point(side, t, 0));
        inner.push(point(side, t, 0));
      }
      continue;
    }
    const n = tear.steps ?? (side === "top" || side === "bottom" ? 34 : 16);
    let d = amp * rand();
    for (let i = 0; i <= n; i++) {
      // A wandering depth with the odd deeper nick, not uniform noise.
      d += (rand() - 0.5) * amp * 0.9;
      if (rand() < 0.08) d += (rand() - 0.3) * amp;
      d = Math.min(amp, Math.max(0, d));
      const t = i === 0 ? 0 : i === n ? 1 : (i + (rand() - 0.5) * 0.7) / n;
      outer.push(point(side, t, d * 0.45));
      inner.push(point(side, t, d + 1 + rand() * 1.6));
    }
  }
  const result = { outer: `polygon(${outer.join(",")})`, inner: `polygon(${inner.join(",")})` };
  cache.set(key, result);
  return result;
}

/**
 * Keyframes for the page-turn: a jagged, slightly slanted rip travelling across
 * the window. The outgoing page keeps one side of the line and the incoming
 * page the other; the thin gap between them shows bright paper core.
 */
export function tearKeyframes(): string {
  const rand = rng(77);
  const N = 26;
  const ys: number[] = [];
  const a: number[] = [];
  const b: number[] = [];
  let j = 0;
  for (let i = 0; i <= N; i++) {
    const y = i === 0 ? -2 : i === N ? 102 : (i / N) * 100 + (rand() - 0.5) * 2.4;
    j += (rand() - 0.5) * 1.5;
    if (rand() < 0.12) j += (rand() - 0.5) * 2.2;
    j = Math.max(-1.8, Math.min(1.8, j));
    ys.push(y);
    a.push(j + (y - 50) * 0.07);
    b.push(j + (y - 50) * 0.07 - 0.35 - rand() * 0.75);
  }
  const line = (xs: number[], x: number): string[] =>
    xs.map((dx, i) => `${(x + dx).toFixed(2)}% ${ys[i]!.toFixed(2)}%`);
  const rightOf = (x: number): string => `polygon(${[...line(a, x), "140% 102%", "140% -2%"].join(",")})`;
  const leftOf = (x: number): string => `polygon(${[...line(b, x), "-40% 102%", "-40% -2%"].join(",")})`;
  const FROM = 112;
  const TO = -12;
  return `
@keyframes tear-right-in { from { clip-path: ${rightOf(FROM)} } to { clip-path: ${rightOf(TO)} } }
@keyframes tear-left-out { from { clip-path: ${leftOf(FROM)} } to { clip-path: ${leftOf(TO)} } }
@keyframes tear-right-out { from { clip-path: ${rightOf(TO)} } to { clip-path: ${rightOf(FROM)} } }
@keyframes tear-left-in { from { clip-path: ${leftOf(TO)} } to { clip-path: ${leftOf(FROM)} } }`;
}
