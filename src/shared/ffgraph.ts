// ffmpeg argument builders. Pure (no imports) so the validation script can run
// the exact graph the app exports with.

export type EncoderId = "nvenc-cuda" | "nvenc" | "qsv" | "amf" | "x264";

/** The rate everything is mixed at. Must equal SAMPLE_RATE in mix.ts, which this file cannot import. */
const RATE = 48000;

export interface GraphTrack {
  channels: number;
  /** Linear gain. */
  gain: number;
  mono: boolean;
}

/** Bring any channel layout to stereo, identically for preview and export. */
function toStereo(channels: number): string[] {
  if (channels === 1) return ["pan=stereo|c0=c0|c1=c0"];
  if (channels === 2) return [];
  return ["aformat=channel_layouts=stereo"];
}

const MONO = "pan=stereo|c0=0.5*c0+0.5*c1|c1=0.5*c0+0.5*c1";

/**
 * Decode one audio track to raw interleaved stereo f32le @ 48 kHz on stdout.
 * Float, like the export's own filter graph, so peaks a recording carries above
 * full scale reach the preview mix exactly as they reach the export mix.
 *
 * `start` begins that many whole seconds into the clip instead, for a clip too
 * long to decode whole. ffmpeg lands the seek on the sample, so the first frame
 * out is the one stamped `start`.
 */
export function pcmArgs(input: string, track: number, channels: number, start = 0): string[] {
  const chain = [...toStereo(channels), `aresample=${RATE}:async=1:first_pts=0`].join(",");
  // oxfmt-ignore
  return [
    "-v", "error", "-nostdin",
    ...(start > 0 ? ["-ss", String(Math.floor(start))] : []),
    "-i", input,
    "-map", `0:a:${track}`,
    "-af", chain,
    "-f", "f32le", "-acodec", "pcm_f32le", "-ac", "2", "-ar", String(RATE),
    "pipe:1",
  ];
}

/** The export mix: per track stereo -> (mono) -> gain, then an unnormalised sum. */
export function mixGraph(tracks: GraphTrack[]): { graph: string; out: string } {
  const parts: string[] = [];
  const labels: string[] = [];
  tracks.forEach((t, i) => {
    const chain = [...toStereo(t.channels), `aresample=${RATE}`];
    if (t.mono) chain.push(MONO);
    chain.push(`volume=${t.gain.toFixed(8)}`);
    parts.push(`[0:a:${i}]${chain.join(",")}[t${i}]`);
    labels.push(`[t${i}]`);
  });
  const only = tracks.length === 1 ? parts[0] : undefined;
  if (only) return { graph: only.replace(/\[t0\]$/, "[mix]"), out: "[mix]" };
  parts.push(`${labels.join("")}amix=inputs=${tracks.length}:normalize=0:dropout_transition=0:duration=longest[mix]`);
  return { graph: parts.join(";"), out: "[mix]" };
}

export function videoArgs(enc: EncoderId): string[] {
  switch (enc) {
    case "nvenc-cuda":
      return ["-c:v", "h264_nvenc", "-preset", "p5", "-tune", "hq", "-rc", "vbr", "-cq", "21", "-b:v", "0"];
    case "nvenc":
      // oxfmt-ignore
      return ["-pix_fmt", "yuv420p", "-c:v", "h264_nvenc", "-preset", "p5", "-tune", "hq", "-rc", "vbr", "-cq", "21", "-b:v", "0"];
    case "qsv":
      return ["-pix_fmt", "nv12", "-c:v", "h264_qsv", "-preset", "medium", "-global_quality", "22"];
    case "amf":
      // oxfmt-ignore
      return ["-pix_fmt", "yuv420p", "-c:v", "h264_amf", "-quality", "quality", "-rc", "cqp", "-qp_i", "20", "-qp_p", "22"];
    case "x264":
      return ["-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "19"];
  }
}

export interface ExportArgs {
  input: string;
  output: string;
  start: number;
  duration: number;
  tracks: GraphTrack[];
  encoder: EncoderId;
}

export function exportArgs(o: ExportArgs): string[] {
  const args = ["-hide_banner", "-nostdin", "-y"];
  if (o.encoder === "nvenc-cuda") args.push("-hwaccel", "cuda", "-hwaccel_output_format", "cuda");
  args.push("-ss", o.start.toFixed(6), "-t", o.duration.toFixed(6), "-i", o.input);
  if (o.tracks.length) {
    const { graph, out } = mixGraph(o.tracks);
    args.push("-filter_complex", graph, "-map", "0:v:0", "-map", out);
  } else {
    args.push("-map", "0:v:0", "-an");
  }
  args.push(...videoArgs(o.encoder));
  if (o.tracks.length) args.push("-c:a", "aac", "-aac_coder", "twoloop", "-q:a", "8", "-ar", String(RATE), "-ac", "2");
  // oxfmt-ignore
  args.push(
    "-map_metadata", "0",
    "-movflags", "+faststart",
    "-progress", "pipe:1", "-stats_period", "0.25", "-nostats",
    "-f", "mp4", o.output,
  );
  return args;
}
