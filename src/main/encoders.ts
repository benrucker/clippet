import type { EncoderId } from "@shared/ffgraph";
import type { EncoderInfo } from "@shared/types";
import { FFMPEG, run } from "./ffmpeg";

export const ENCODER_LABELS: Record<EncoderId, string> = {
  "nvenc-cuda": "NVIDIA NVENC",
  nvenc: "NVIDIA NVENC",
  qsv: "Intel Quick Sync",
  amf: "AMD AMF",
  x264: "x264 (CPU)",
};

const HW: { id: EncoderId; codec: string }[] = [
  { id: "nvenc", codec: "h264_nvenc" },
  { id: "qsv", codec: "h264_qsv" },
  { id: "amf", codec: "h264_amf" },
];

let encoders: Promise<EncoderId[]> | null = null;

/** Hardware encoders that actually work on this machine, best first, then x264. */
export function detectEncoders(): Promise<EncoderId[]> {
  encoders ??= (async () => {
    const ok = await Promise.all(
      HW.map(async ({ codec }) => {
        // Listing an encoder proves nothing; a driver has to accept a real frame.
        // oxfmt-ignore
        const r = await run(FFMPEG, [
          "-v", "error", "-nostdin",
          "-f", "lavfi", "-i", "color=c=black:s=640x360:r=30:d=0.2",
          "-pix_fmt", codec === "h264_qsv" ? "nv12" : "yuv420p",
          "-c:v", codec, "-f", "null", "-",
        ]);
        return r.code === 0;
      }),
    );
    return [...HW.filter((_, i) => ok[i]).map((h) => h.id), "x264"];
  })();
  return encoders;
}

export async function bestEncoder(): Promise<EncoderInfo> {
  const id = (await detectEncoders())[0] ?? "x264";
  return { label: ENCODER_LABELS[id], gpu: id !== "x264" };
}

/** The encoders worth trying for one clip, best first. */
export function encoderLadder(available: EncoderId[], pixFmt: string): EncoderId[] {
  // Decoding on the GPU too keeps frames in VRAM end to end; it only works
  // for plain 8-bit 4:2:0, so anything else decodes on the CPU instead.
  const gpuDecode = available.includes("nvenc") && /^(yuv420p|yuvj420p|nv12)$/.test(pixFmt);
  return gpuDecode ? ["nvenc-cuda", ...available] : available;
}
