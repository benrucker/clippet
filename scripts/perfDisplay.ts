import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import type { ElectronApplication, Page } from "@playwright/test";
import { frameStats, restProblem, type FrameStats, type Unfit } from "./perfStats.ts";

function powershell(script: string): void {
  spawnSync("powershell", ["-NoProfile", "-Command", script], { windowsHide: true });
}

const USER32 =
  "Add-Type -Namespace Win -Name User -MemberDefinition '" +
  '[DllImport("user32.dll")] public static extern void mouse_event(uint flags, int dx, int dy, uint data, System.UIntPtr extra);' +
  '[DllImport("user32.dll")] public static extern System.IntPtr SendMessage(System.IntPtr window, uint message, System.IntPtr w, System.IntPtr l);' +
  '[DllImport("user32.dll")] public static extern System.IntPtr GetShellWindow();' +
  "';";

/** Wakes the displays, as any input does: the mouse moves a pixel and back. */
const wakeDisplays = (): void =>
  powershell(
    `${USER32} [Win.User]::mouse_event(1, 1, 0, 0, [UIntPtr]::Zero); [Win.User]::mouse_event(1, -1, 0, 0, [UIntPtr]::Zero)`,
  );

/** Turns the displays off again, as the Windows display timeout does. */
export const sleepDisplays = (): void =>
  powershell(
    `${USER32} [void][Win.User]::SendMessage([Win.User]::GetShellWindow(), 0x0112, [IntPtr]0xF170, [IntPtr]2)`,
  );

/** How the page paints with nothing going on. */
async function atRest(page: Page, ms: number): Promise<FrameStats> {
  return frameStats(
    await page.evaluate(
      () =>
        new Promise<number[]>((resolve) => {
          const frames: number[] = [];
          function frame(t: number): void {
            frames.push(t);
            if (t - (frames[0] ?? t) >= 1000) resolve(frames);
            else requestAnimationFrame(frame);
          }
          requestAnimationFrame(frame);
        }),
    ),
    ms,
  );
}

/**
 * Waits for the page to paint in step with the display, with nothing else
 * taking time. Displays that are asleep are woken, once in a run: `wokeAt` is
 * when they were, by the clock, if they have been. Resolves with what is still
 * wrong when it gives up.
 */
export async function steady(
  page: Page,
  ms: number,
  wokeAt: number | null,
  tries = 4,
): Promise<{ problem: Unfit | null; wokeAt: number | null }> {
  const problem = restProblem(await atRest(page, ms), ms);
  if (!problem || tries === 0) return { problem, wokeAt };
  const wake = problem.kind === "out of step" && wokeAt === null;
  if (wake) wakeDisplays();
  await sleep(wake ? 3000 : 2000);
  return steady(page, ms, wake ? Date.now() : wokeAt, tries - 1);
}

export async function protectDisplay(app: ElectronApplication) {
  await app.evaluate(({ BrowserWindow, powerSaveBlocker, app: electronApp }) => {
    powerSaveBlocker.start("prevent-display-sleep");
    // Kept in front, because a covered window need not be painted.
    electronApp.on("browser-window-created", (_event, window) => window.setAlwaysOnTop(true));
    BrowserWindow.getAllWindows().forEach((window) => window.setAlwaysOnTop(true));
  });
}
export async function maySleep(app: ElectronApplication, wokeAt: number | null) {
  // Waking the displays counted as input. Any since then is somebody at the machine, who wants them on.
  const idleSeconds = await app.evaluate(({ powerMonitor }) => powerMonitor.getSystemIdleTime());
  return wokeAt !== null && idleSeconds >= (Date.now() - wokeAt) / 1000 - 2;
}
