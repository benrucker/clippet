// Builds the app, packages the installer and installs it over the current copy.
// Run with: pnpm install-app
import { execFileSync, execSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

if (process.platform !== "win32") {
  console.error("install-app only supports Windows.");
  process.exit(1);
}

const root = path.resolve(import.meta.dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf-8"));
const product = pkg.build.productName;
// A one-click install for one user goes in a folder named after the package, not the product.
const installed = path.join(
  process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local"),
  "Programs",
  pkg.name,
  `${product}.exe`,
);

/** Is the installed copy (not a dev build) running right now? */
function isRunning() {
  const r = spawnSync(
    "powershell",
    [
      "-NoProfile",
      "-Command",
      `(Get-Process -Name '${product}' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq '${installed}' } | Measure-Object).Count`,
    ],
    { encoding: "utf-8" },
  );
  return Number(r.stdout.trim()) > 0;
}

const wasRunning = isRunning();
const step = (label) => console.log(`\n> ${label}`);

step("Building and packaging");
execSync("pnpm dist", { cwd: root, stdio: "inherit" });

const setup = path.join(root, "dist", `${product} Setup ${pkg.version}.exe`);
if (!fs.existsSync(setup)) {
  console.error(`Expected the installer at ${setup}, but it is not there.`);
  process.exit(1);
}

// The installer closes a running copy itself before replacing it.
step("Installing");
execFileSync(setup, ["/S"], { stdio: "inherit" });

if (!fs.existsSync(installed)) {
  console.error(`The installer finished, but ${installed} is missing.`);
  process.exit(1);
}

if (wasRunning) {
  step(`Reopening ${product}`);
  spawn(installed, [], { detached: true, stdio: "ignore" }).unref();
}
console.log(`\nInstalled ${product} ${pkg.version} to ${installed}`);
