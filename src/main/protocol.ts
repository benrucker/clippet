import { spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import type { Readable } from "node:stream";
import { protocol } from "electron";
import { pcmArgs } from "@shared/ffgraph";
import { SCHEME } from "@shared/urls";
import { isClipPath } from "./config";
import { FFMPEG } from "./ffmpeg";
import { VIDEO_MIME } from "./library";
import { thumbPath } from "./thumbs";

// Serves the URLs described in shared/urls.ts.

const CORS = { "Access-Control-Allow-Origin": "*" };

/**
 * What has each clip open, as the call that makes it let go: file streams, and
 * the decoders of a streamed clip, which stay alive for as long as it is open
 * in the editor. They are all released before the file is moved.
 */
const holders = new Map<string, Set<() => void>>();

/** Notes that something has `file` open. Returns the call that forgets it again. */
function hold(file: string, release: () => void): () => void {
  let set = holders.get(file);
  if (!set) holders.set(file, (set = new Set()));
  set.add(release);
  return () => {
    const now = holders.get(file);
    if (now?.delete(release) && now.size === 0) holders.delete(file);
  };
}

export function releaseFile(file: string): void {
  const set = holders.get(file);
  if (!set) return;
  holders.delete(file);
  for (const release of set) release();
}

/**
 * Node stream -> web stream with backpressure, tolerant of the consumer going
 * away mid-read (Chromium abandons media range requests constantly).
 */
function toWeb(src: Readable, onDone: () => void): ReadableStream<Uint8Array> {
  let done = false;
  const finish = (): void => {
    if (done) return;
    done = true;
    onDone();
  };
  return new ReadableStream<Uint8Array>({
    start(controller) {
      src.on("data", (chunk: Buffer) => {
        if (done) return;
        try {
          controller.enqueue(chunk);
          if ((controller.desiredSize ?? 1) <= 0) src.pause();
        } catch {
          finish();
          src.destroy();
        }
      });
      src.on("end", () => {
        if (!done) {
          try {
            controller.close();
          } catch {
            /* already closed */
          }
        }
        finish();
      });
      src.on("error", (e) => {
        if (!done) {
          try {
            controller.error(e);
          } catch {
            /* already closed */
          }
        }
        finish();
      });
      src.on("close", finish);
    },
    pull() {
      src.resume();
    },
    cancel() {
      finish();
      src.destroy();
    },
  });
}

async function serveMedia(req: Request, file: string): Promise<Response> {
  const { size } = await fs.stat(file);
  const type = VIDEO_MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream";
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.get("range") ?? "");
  let start = 0;
  let end = size - 1;
  if (range) {
    if (range[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(Number(range[2]), size - 1);
    } else if (range[2]) {
      start = Math.max(0, size - Number(range[2]));
    }
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { ...CORS, "Content-Range": `bytes */${size}` } });
    }
  }
  const stream = createReadStream(file, { start, end, highWaterMark: 1 << 20 });
  const body = toWeb(
    stream,
    hold(file, () => stream.destroy()),
  );
  return new Response(body, {
    status: range ? 206 : 200,
    headers: {
      ...CORS,
      "Content-Type": type,
      "Accept-Ranges": "bytes",
      "Content-Length": String(end - start + 1),
      ...(range ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
    },
  });
}

function servePcm(file: string, track: number, channels: number, start: number): Response {
  const child = spawn(FFMPEG, pcmArgs(file, track, channels, start), {
    windowsHide: true,
    stdio: ["ignore", "pipe", "ignore"],
  });
  child.on("error", () => {});
  const kill = (): void => {
    if (child.exitCode === null) child.kill();
  };
  const forget = hold(file, kill);
  child.on("exit", forget);
  const body = toWeb(child.stdout, () => {
    forget();
    kill();
  });
  return new Response(body, { headers: { ...CORS, "Content-Type": "application/octet-stream" } });
}

async function serveThumb(name: string): Promise<Response> {
  const file = thumbPath(name);
  if (!file) return new Response(null, { status: 404 });
  const data = await fs.readFile(file);
  return new Response(new Uint8Array(data), {
    headers: { ...CORS, "Content-Type": "image/jpeg", "Cache-Control": "max-age=31536000, immutable" },
  });
}

export function registerScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
    },
  ]);
}

export function installProtocol(): void {
  protocol.handle(SCHEME, async (req) => {
    try {
      const url = new URL(req.url);
      if (url.hostname === "thumb") return await serveThumb(url.pathname.slice(1));

      const file = url.searchParams.get("p");
      if (!isClipPath(file)) return new Response(null, { status: 403 });
      if (url.hostname === "media") return await serveMedia(req, file);
      if (url.hostname === "pcm") {
        const track = Number(url.searchParams.get("t")) || 0;
        const channels = Number(url.searchParams.get("c")) || 2;
        const start = Number(url.searchParams.get("s")) || 0;
        return servePcm(file, track, channels, start);
      }
      return new Response(null, { status: 404 });
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}
