import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { errorMessage } from "@shared/errors";
import { exportArgs, type EncoderId, type ExportArgs } from "@shared/ffgraph";
import { INVALID_NAME_CHARS, MAX_NAME_LENGTH } from "@shared/fileName";
import { dbToGain } from "@shared/mix";
import { DEFAULT_TRACK, type ExportProgress, type ExportRequest, type ExportResult } from "@shared/types";
import { detectEncoders, ENCODER_LABELS, encoderLadder } from "./encoders";
import { FFMPEG } from "./ffmpeg";
import { ARCHIVE_DIR } from "./library";
import { probe } from "./probe";
import { releaseFile } from "./protocol";

/** One export at a time. `child` is the ffmpeg process of the attempt in flight. */
interface Job {
  child: ChildProcess | null;
  cancelled: boolean;
}

let current: Job | null = null;

export function cancelExport(): void {
  if (!current) return;
  current.cancelled = true;
  current.child?.kill();
}

const fail = (error: string): ExportResult => ({ ok: false, cancelled: false, error });

function encode(
  job: Job,
  args: string[],
  duration: number,
  onFraction: (f: number) => void,
): Promise<{ ok: boolean; log: string }> {
  return new Promise((resolve) => {
    const child = spawn(FFMPEG, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    job.child = child;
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
    child.on("error", (e) => resolve({ ok: false, log: String(e) }));
    child.on("close", (code) => resolve({ ok: code === 0, log }));
  });
}

/**
 * Renders with the first encoder on the ladder that manages it. When none
 * does, `log` is what the last one had to say. A cancelled job starts no
 * further attempt, including the first.
 */
async function render(
  job: Job,
  args: Omit<ExportArgs, "encoder">,
  ladder: EncoderId[],
  onProgress: (p: ExportProgress) => void,
): Promise<{ ok: boolean; log: string }> {
  let log = "";
  for (const encoder of ladder) {
    if (job.cancelled) break;
    const label = ENCODER_LABELS[encoder];
    onProgress({ fraction: 0, encoder: label });
    const r = await encode(job, exportArgs({ ...args, encoder }), args.duration, (fraction) =>
      onProgress({ fraction, encoder: label }),
    );
    if (job.cancelled || r.ok) return r;
    log = r.log;
  }
  return { ok: false, log };
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Windows briefly refuses to move files another handle is still letting go of. */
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

function sanitizeName(name: string): string {
  const cleaned = name
    .replace(new RegExp(INVALID_NAME_CHARS, "g"), "")
    .replace(/[. ]+$/, "")
    .trim()
    .slice(0, MAX_NAME_LENGTH);
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(cleaned) ? "" : cleaned;
}

/**
 * Puts a finished render in the original's place: the original moves to
 * `archived/`, then the render takes its final name. Resolves with that path.
 * If the render cannot be moved in, the original goes back where it was.
 */
async function publish(
  original: string,
  rendered: string,
  name: string,
  times: { atime: Date; mtime: Date },
): Promise<string> {
  const dir = path.dirname(original);
  const archiveDir = path.join(dir, ARCHIVE_DIR);
  await fs.mkdir(archiveDir, { recursive: true });
  const ext = path.extname(original);
  const archivedPath = await uniquePath(archiveDir, path.basename(original, ext), ext);
  releaseFile(original);
  await renameRetry(original, archivedPath);

  let outputPath: string;
  try {
    // Chosen only now: with the original out of the way, the export can take its name.
    outputPath = await uniquePath(dir, name, ".mp4");
    await renameRetry(rendered, outputPath);
  } catch (e) {
    try {
      await renameRetry(archivedPath, original);
    } catch {
      const where = path.join(ARCHIVE_DIR, path.basename(archivedPath));
      throw new Error(`${errorMessage(e)}. The original could not be moved back and is now at ${where}`, { cause: e });
    }
    throw e;
  }
  // Keep the clip where it was in "most recent first" order.
  await fs.utimes(outputPath, times.atime, times.mtime).catch(() => {});
  return outputPath;
}

export async function exportClip(req: ExportRequest, onProgress: (p: ExportProgress) => void): Promise<ExportResult> {
  if (current) return fail("An export is already running");
  const job: Job = (current = { child: null, cancelled: false });
  const tmp = path.join(path.dirname(req.path), `.clippet-${process.pid}-${Date.now()}.tmp`);

  try {
    const name = sanitizeName(req.name);
    if (!name) return fail("That file name is not valid");

    const [info, stat, available] = await Promise.all([probe(req.path), fs.stat(req.path), detectEncoders()]);
    const start = Math.max(0, Math.min(req.start, info.duration));
    const end = Math.max(start, Math.min(req.end, info.duration));
    const duration = end - start;
    if (duration < 0.05) return fail("The selection is empty");

    const tracks = info.audio.map((a, i) => ({
      channels: a.channels,
      gain: dbToGain(req.tracks[i]?.db ?? DEFAULT_TRACK.db),
      mono: req.tracks[i]?.mono ?? DEFAULT_TRACK.mono,
    }));

    const rendered = await render(
      job,
      { input: req.path, output: tmp, start, duration, tracks },
      encoderLadder(available, info.pixFmt),
      onProgress,
    );
    if (job.cancelled) return { ok: false, cancelled: true, error: "Export cancelled" };
    if (!rendered.ok) {
      // oxlint-disable-next-line unicorn/prefer-array-find -- findLast is not in the ES2022 lib this compiles against
      const reason = rendered.log.trim().split("\n").filter(Boolean).pop() ?? "unknown error";
      return fail(`ffmpeg could not render this clip: ${reason}`);
    }

    // The render is complete. Only now does the original move out of the way.
    return { ok: true, outputPath: await publish(req.path, tmp, name, stat) };
  } catch (e) {
    return fail(errorMessage(e));
  } finally {
    // A render that was published has already left this path.
    await fs.rm(tmp, { force: true }).catch(() => {});
    current = null;
  }
}
