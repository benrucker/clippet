import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { DEHUM } from "@shared/dehum";
import { errorMessage } from "@shared/errors";
import { encoderLadder, exportArgs, type EncoderId, type ExportArgs } from "@shared/ffgraph";
import { sanitizeName } from "@shared/fileName";
import { dbToGain } from "@shared/mix";
import { DEFAULT_TRACK, hasDehum, type ExportProgress, type ExportRequest, type ExportResult } from "@shared/types";
import { audioStamps } from "./audioStamps";
import { detectEncoders, ENCODER_LABELS } from "./encoders";
import { FFMPEG } from "./ffmpeg";
import { CLIPS_DIR } from "./library";
import { probe } from "./probe";

/** How to stop the export that is running. There is one at a time. */
let current: AbortController | null = null;

export function cancelExport(): void {
  current?.abort();
}

const fail = (error: string): ExportResult => ({ ok: false, cancelled: false, error });

/**
 * Runs ffmpeg to its end. Aborting `signal` kills it, and the encode then
 * counts as failed. Either way it resolves once ffmpeg has gone, and with it
 * its hold on the file it was writing.
 */
function encode(
  args: string[],
  duration: number,
  signal: AbortSignal,
  onFraction: (f: number) => void,
): Promise<{ ok: boolean; log: string }> {
  return new Promise((resolve) => {
    const child = spawn(FFMPEG, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const kill = (): void => void child.kill();
    signal.addEventListener("abort", kill, { once: true });
    let log = "";
    let buf = "";
    child.stdout.on("data", (d: Buffer) => {
      buf += d.toString();
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        const m = /^out_time_us=(\d+)/.exec(line);
        if (m) onFraction(Math.min(1, Number(m[1]) / 1e6 / duration));
      }
    });
    child.stderr.on("data", (d: Buffer) => {
      log = (log + d.toString()).slice(-4000);
    });
    const over = (result: { ok: boolean; log: string }): void => {
      signal.removeEventListener("abort", kill);
      resolve(result);
    };
    child.on("error", (e) => over({ ok: false, log: String(e) }));
    child.on("close", (code) => over({ ok: code === 0, log }));
  });
}

/**
 * Renders with the first encoder on the ladder that manages it. When none
 * does, `log` is what the last one had to say. Once `signal` has aborted no
 * further attempt is started, including the first.
 */
async function render(
  args: Omit<ExportArgs, "encoder">,
  ladder: EncoderId[],
  signal: AbortSignal,
  onProgress: (p: ExportProgress) => void,
): Promise<{ ok: boolean; log: string }> {
  let log = "";
  for (const encoder of ladder) {
    if (signal.aborted) break;
    const label = ENCODER_LABELS[encoder];
    onProgress({ fraction: 0, encoder: label });
    const r = await encode(exportArgs({ ...args, encoder }), args.duration, signal, (fraction) =>
      onProgress({ fraction, encoder: label }),
    );
    if (r.ok) return r;
    log = r.log;
  }
  return { ok: false, log };
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Windows briefly refuses to rename a file another handle is still letting go of, as a virus scanner's is. */
async function renameRetry(from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.rename(from, to);
      return;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (attempt >= 12 || (code !== "EBUSY" && code !== "EPERM" && code !== "EACCES")) throw e;
      await sleep(120);
    }
  }
}

async function uniquePath(dir: string, base: string, ext: string): Promise<string> {
  for (let n = 1; ; n++) {
    const candidate = path.join(dir, n === 1 ? `${base}${ext}` : `${base} (${n})${ext}`);
    try {
      await fs.access(candidate);
    } catch {
      return candidate;
    }
  }
}

/**
 * Gives a finished render its name in the clips folder, with a number after
 * it if a clip there already has that name. Resolves with the path.
 */
async function publish(
  rendered: string,
  clipsFolder: string,
  name: string,
  times: { atime: Date; mtime: Date },
): Promise<string> {
  const outputPath = await uniquePath(clipsFolder, name, ".mp4");
  await renameRetry(rendered, outputPath);
  // A clip is dated as its recording is, so clips sort by when they were played, not when they were cut.
  await fs.utimes(outputPath, times.atime, times.mtime).catch(() => {});
  return outputPath;
}

/**
 * Cuts a clip from a recording into the `clips` folder beside it. The
 * recording is only read.
 */
export async function exportClip(req: ExportRequest, onProgress: (p: ExportProgress) => void): Promise<ExportResult> {
  if (current) return fail("An export is already running");
  const { signal } = (current = new AbortController());
  const clipsFolder = path.join(path.dirname(req.path), CLIPS_DIR);
  // Rendered where it will be kept, so giving it its name is a rename and never a copy.
  const tmp = path.join(clipsFolder, `.clippet-${process.pid}-${Date.now()}.tmp`);

  try {
    const name = sanitizeName(req.name);
    if (!name) return fail("That file name is not valid");
    await fs.mkdir(clipsFolder, { recursive: true });

    const [info, stat, available, stamps] = await Promise.all([
      probe(req.path),
      fs.stat(req.path),
      detectEncoders(),
      audioStamps(req.path),
    ]);
    const start = Math.max(0, Math.min(req.start, info.duration));
    const end = Math.max(start, Math.min(req.end, info.duration));
    const duration = end - start;
    if (duration < 0.05) return fail("The selection is empty");

    const tracks = info.audio.map((a, i) => ({
      channels: a.channels,
      gain: dbToGain(req.tracks[i]?.db ?? DEFAULT_TRACK.db),
      mono: req.tracks[i]?.mono ?? DEFAULT_TRACK.mono,
      // A track has only the effects it can have, whatever is asked for.
      filter: hasDehum(a) && req.tracks[i]?.effects.dehum ? DEHUM : undefined,
    }));

    const rendered = await render(
      { input: req.path, output: tmp, start, duration, tracks, source: path.basename(req.path), stamps },
      encoderLadder(available, info.pixFmt),
      signal,
      onProgress,
    );
    if (signal.aborted) return { ok: false, cancelled: true, error: "Export cancelled" };
    if (!rendered.ok) {
      // oxlint-disable-next-line unicorn/prefer-array-find -- findLast is not in the ES2022 lib this compiles against
      const reason = rendered.log.trim().split("\n").filter(Boolean).pop() ?? "unknown error";
      return fail(`ffmpeg could not render this clip: ${reason}`);
    }

    return { ok: true, outputPath: await publish(tmp, clipsFolder, name, stat) };
  } catch (e) {
    return fail(errorMessage(e));
  } finally {
    // A render that was published has already left this path.
    await fs.rm(tmp, { force: true }).catch(() => {});
    // An export that saved nothing leaves no folder behind either. This fails, as it should, when clips are in it.
    await fs.rmdir(clipsFolder).catch(() => {});
    current = null;
  }
}
