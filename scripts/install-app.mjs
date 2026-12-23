// Builds the app, packages the installer and installs it over the current copy.
// Run with: pnpm install-app
import { execFileSync, execSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

if (process.platform !== "win32") {
  console.error("install-app only supports Windows.");
  process.exit(1);
}

const root = path.resolve(import.meta.dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf-8"));
const product = pkg.build.productName;
// NSIS remembers the chosen folder across silent installs.
function installedExe() {
  const folder = execFileSync(
    "powershell",
    [
      "-NoProfile",
      "-Command",
      `[Console]::OutputEncoding = [Text.Encoding]::UTF8
       [Microsoft.Win32.Registry]::GetValue('HKEY_CURRENT_USER\\Software\\${pkg.build.nsis.guid}', 'InstallLocation', $null)`,
    ],
    { encoding: "utf8" },
  ).trim();
  return folder && path.join(folder, `${product}.exe`);
}

/** Is the installed copy (not a dev build) running right now? */
function isRunning(installed) {
  const r = spawnSync(
    "powershell",
    [
      "-NoProfile",
      "-Command",
      `(Get-Process -Name '${product}' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $env:CLIPPET_EXE } | Measure-Object).Count`,
    ],
    { encoding: "utf-8", env: { ...process.env, CLIPPET_EXE: installed } },
  );
  return Number(r.stdout.trim()) > 0;
}

const wasRunning = isRunning(installedExe());
const step = (label) => console.log(`\n> ${label}`);

step("Building and packaging");
execSync("pnpm dist", { cwd: root, stdio: "inherit" });

const setup = path.join(root, "dist", `${product}-Setup-${pkg.version}.exe`);
if (!fs.existsSync(setup)) {
  console.error(`Expected the installer at ${setup}, but it is not there.`);
  process.exit(1);
}

// The installer closes a running copy itself before replacing it.
step("Installing");
execFileSync(setup, ["/S"], { stdio: "inherit" });

const installed = installedExe();
if (!fs.existsSync(installed)) {
  console.error(`The installer finished, but ${installed} is missing.`);
  process.exit(1);
}

if (wasRunning) {
  step(`Reopening ${product}`);
  spawn(installed, [], { detached: true, stdio: "ignore" }).unref();
}
console.log(`\nInstalled ${product} ${pkg.version} to ${installed}`);
