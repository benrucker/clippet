// Halftone screens generated once at startup as SVG data URIs. They are plain
// background images afterwards: no blend modes or filters at paint time.

const svg = (w: number, h: number, body: string): string =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}'>${body}</svg>`,
  )}")`;

/** A horizontally tileable strip of dots that shrink to nothing from top to bottom. */
function fade(color: string, cell: number, rows: number, cols: number): string {
  const rowH = cell * 0.866;
  let dots = '';
  for (let j = 0; j < rows; j++) {
    const r = cell * 0.56 * Math.pow(1 - j / rows, 1.15);
    if (r < 0.25) continue;
    const odd = j % 2;
    for (let i = -odd; i < cols; i++) {
      const cx = (i + 0.5 + odd * 0.5) * cell;
      dots += `<circle cx='${cx.toFixed(2)}' cy='${((j + 0.5) * rowH).toFixed(2)}' r='${r.toFixed(2)}'/>`;
    }
  }
  return svg(cols * cell, Math.ceil(rows * rowH), `<g fill='${color}'>${dots}</g>`);
}

/** A round burst: dots at a 45° screen angle, largest at the centre. */
function burst(color: string, size: number, cell: number): string {
  const c = size / 2;
  let dots = '';
  const n = Math.ceil(size / cell) + 2;
  for (let u = -n; u <= n; u++) {
    for (let v = -n; v <= n; v++) {
      const x = c + ((u - v) * cell) / Math.SQRT2;
      const y = c + ((u + v) * cell) / Math.SQRT2;
      const d = Math.hypot(x - c, y - c) / c;
      if (d >= 1) continue;
      const r = cell * 0.47 * Math.pow(1 - d, 0.75);
      if (r < 0.3) continue;
      dots += `<circle cx='${x.toFixed(1)}' cy='${y.toFixed(1)}' r='${r.toFixed(2)}'/>`;
    }
  }
  return svg(size, size, `<g fill='${color}'>${dots}</g>`);
}

/** Fine paper grain: one small noise tile, rasterised once and repeated. */
const GRAIN = svg(
  220,
  220,
  "<filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/>" +
    "<feColorMatrix values='0 0 0 0 .11  0 0 0 0 .10  0 0 0 0 .08  0 0 0 .55 -.14'/></filter>" +
    "<rect width='100%' height='100%' filter='url(#n)'/>",
);

export function installHalftones(): void {
  const s = document.documentElement.style;
  s.setProperty('--ht-fade-ink', fade('#1c1915', 7, 9, 12));
  s.setProperty('--ht-fade-red', fade('#e4412b', 7, 9, 12));
  s.setProperty('--ht-fade-paper', fade('#e9e2d0', 6, 8, 12));
  s.setProperty('--ht-burst-red', burst('#e4412b', 360, 9));
  s.setProperty('--ht-burst-ink', burst('#1c1915', 360, 9));
  s.setProperty('--grain', GRAIN);
}
