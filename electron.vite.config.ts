import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";
import type { Plugin } from "vite";
import { SCHEME } from "./src/shared/urls";

const alias = { "@shared": resolve(__dirname, "src/shared") };

// Production only: the dev server needs inline scripts and websockets for HMR.
const CSP = [
  "default-src 'self'",
  "script-src 'self' blob:",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' ${SCHEME}: data:`,
  `media-src ${SCHEME}:`,
  `connect-src ${SCHEME}:`,
  "font-src 'self'",
].join("; ");

const csp = (): Plugin => ({
  name: "clippet-csp",
  apply: "build",
  transformIndexHtml: (html) =>
    html.replace("<head>", `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
});

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias },
    // Only the release workflow sets this. A copy built without it is a local build, and says so.
    define: { __RELEASE__: JSON.stringify(process.env.CLIPPET_RELEASE === "1") },
    build: { rollupOptions: { input: { index: resolve(__dirname, "src/main/index.ts") } } },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias },
    build: { rollupOptions: { input: { index: resolve(__dirname, "src/preload/index.ts") } } },
  },
  renderer: {
    root: resolve(__dirname, "src/renderer"),
    plugins: [react(), csp()],
    resolve: { alias },
    build: { rollupOptions: { input: { index: resolve(__dirname, "src/renderer/index.html") } } },
  },
});
