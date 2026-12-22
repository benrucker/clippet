import { defineConfig } from "@playwright/test";

// The UI tests. Playwright starts the built app in `out/`, clicks through its
// real window and checks what the page and the disk then hold. `pnpm test:ui`
// builds first. test/ui/app.ts says how the app is started.
export default defineConfig({
  testDir: "test/ui",
  // An export, or a first launch on a cold CI machine, can take a while.
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // One copy of the app at a time, so a run looks the same on every machine.
  workers: 1,
  forbidOnly: process.env.CI !== undefined,
  reporter: process.env.CI === undefined ? "list" : [["github"], ["list"]],
  // A test that fails keeps its library, its app data and a trace of what the window did.
  outputDir: "test-results",
  preserveOutput: "failures-only",
});
