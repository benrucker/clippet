import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
// Draws the app icon and writes build/icon.png. Run with: pnpm icon
import { app, BrowserWindow } from "electron";

const root = path.resolve(import.meta.dirname, "..");
const SIZE = 1024;

// Small seeded generator, so the torn edge is the same on every run.
let seed = 41;
const rand = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

/** A square sheet whose edges wander like torn paper. */
function sheet(x0, y0, x1, y1, rough) {
  const pts = [];
  const side = (ax, ay, bx, by, nx, ny) => {
    const steps = 26;
    let j = 0;
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      j = Math.max(-rough, Math.min(rough, j + (rand() - 0.5) * rough * 0.9));
      const d = i === 0 ? 0 : j;
      pts.push(`${(ax + (bx - ax) * t + nx * d).toFixed(1)},${(ay + (by - ay) * t + ny * d).toFixed(1)}`);
    }
  };
  side(x0, y0, x1, y0, 0, 1);
  side(x1, y0, x1, y1, -1, 0);
  side(x1, y1, x0, y1, 0, -1);
  side(x0, y1, x0, y0, 1, 0);
  return pts.join(" ");
}

/** Halftone burst: dots on a 45 degree screen that shrink away from the centre. */
function burst(cx, cy, r, pitch) {
  let out = "";
  for (let u = -r; u <= r; u += pitch) {
    for (let v = -r; v <= r; v += pitch) {
      const x = (u - v) * Math.SQRT1_2;
      const y = (u + v) * Math.SQRT1_2;
      const d = Math.hypot(x, y) / r;
      if (d >= 1) continue;
      const dot = pitch * 0.52 * Math.pow(1 - d, 0.75);
      if (dot > 1.2) out += `<circle cx="${(cx + x).toFixed(1)}" cy="${(cy + y).toFixed(1)}" r="${dot.toFixed(1)}"/>`;
    }
  }
  return out;
}

const paper = sheet(84, 84, 892, 892, 13);
const font = pathToFileURL(path.join(root, "node_modules/@fontsource/anton/files/anton-latin-400-normal.woff2")).href;

const html = `<!doctype html><html><head><style>
@font-face { font-family: Anton; src: url('${font}'); }
html, body { margin: 0; background: transparent; }
svg { display: block; }
</style></head><body>
<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">
  <defs><clipPath id="sheet"><polygon points="${paper}"/></clipPath></defs>
  <polygon points="${paper}" fill="#1c1915" transform="translate(52 52)"/>
  <polygon points="${paper}" fill="#f5f0e3"/>
  <g clip-path="url(#sheet)" fill="#e4412b">${burst(600, 400, 430, 50)}</g>
  <text x="470" y="772" text-anchor="middle" font-family="Anton" font-size="730" fill="#1c1915">C</text>
</svg></body></html>`;

app.disableHardwareAcceleration();
setTimeout(() => {
  console.error("timed out");
  app.exit(1);
}, 30_000);
// Not awaited at the top level: Electron holds back `ready` until this module has loaded.
void app.whenReady().then(render);

async function render() {
  const win = new BrowserWindow({
    width: SIZE,
    height: SIZE,
    show: false,
    frame: false,
    transparent: true,
    useContentSize: true,
    webPreferences: { offscreen: true },
  });
  // Offscreen windows hand over every painted frame; keep the latest one.
  let frame = /** @type {import("electron").NativeImage | null} */ (null);
  win.webContents.on("paint", (_e, _dirty, image) => {
    frame = image;
  });
  const tmp = path.join(app.getPath("temp"), "clippet-icon.html");
  fs.writeFileSync(tmp, html);
  await win.loadFile(tmp);
  // Give the web font time to arrive and the letter to repaint.
  await new Promise((r) => setTimeout(r, 1500));
  win.webContents.invalidate();
  await new Promise((r) => setTimeout(r, 500));
  if (!frame) {
    console.error("nothing was painted");
    app.exit(1);
  }
  const image = frame.resize({ width: SIZE, height: SIZE, quality: "best" });
  fs.mkdirSync(path.join(root, "build"), { recursive: true });
  fs.writeFileSync(path.join(root, "build/icon.png"), image.toPNG());
  fs.rmSync(tmp, { force: true });
  console.log("wrote build/icon.png");
  app.exit(0);
}
