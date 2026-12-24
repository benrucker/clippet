// ffmpeg argument builders. Pure (no imports but of types) so the validation
// script can run the exact graph the app exports with.

import type { Biquad, Filter } from "./dehum";

export type EncoderId = "nvenc-cuda" | "nvenc" | "qsv" | "amf" | "x264";

/** The rate everything is mixed at. Must equal SAMPLE_RATE in mix.ts, which this file cannot import. */
const RATE = 48000;

export interface GraphTrack {
  channels: number;
  /** Linear gain. */
  gain: number;
  mono: boolean;
  /** The filter the track goes through first, where one is switched in. */
  filter?: Filter;
}

/** Bring any channel layout to stereo, identically for preview and export. */
function toStereo(channels: number): string[] {
  if (channels === 1) return ["pan=stereo|c0=c0|c1=c0"];
  if (channels === 2) return [];
  return ["aformat=channel_layouts=stereo"];
}

const MONO = "pan=stereo|c0=0.5*c0+0.5*c1|c1=0.5*c0+0.5*c1";

/**
 * One section of a filter, in the form and the precision the preview runs it
 * in. A number is written out in full, so ffmpeg reads the very one the preview has.
 */
const biquad = ([b0, b1, b2, a1, a2]: Biquad): string =>
  `biquad=b0=${b0}:b1=${b1}:b2=${b2}:a0=1:a1=${a1}:a2=${a2}:transform=tdii:precision=f64`;

// Where a track's audio sits in time.
//
// ShadowPlay stamps a packet of audio with about when it was captured, not with
// how many samples came before it. On a real capture the mic's stamps step by
// 544 or 1264 samples where every packet holds 1024, and the game's sit 10 ms
// after the count. Playing each packet at its stamp would tear the audio 47
// times a second, so nothing does. The preview, whether it holds a track whole
// or streams it, and the export all place audio by this one rule instead:
//
//   A track's samples play back to back from the start of the recording. A
//   packet stamped more than a tenth of a second from where that puts it moves
//   the track onto its stamp: silence fills the gap, or the overlap is dropped.
//
// So the audio is never more than a tenth of a second from the picture, which
// follows its own stamps, and is otherwise left as it was recorded.
//
// ffmpeg's resampler applies the rule to what it is given (`placed`), so a
// decode from the start of the recording follows it as it is. A decode from
// partway does not. ffmpeg seeks to a stamp, and would count from wherever that
// one packet's stamp happens to be: up to 11 ms out on the real capture, and
// differently for each track. `audioStart` works out from the stamps where to
// seek so that the decode begins on a sample whose place is known.

/** How many samples a packet of AAC holds. */
const PACKET = 1024;
/** How far a packet's stamp may be from where the count puts the packet, in seconds, before the track moves onto it. */
const STRAY_SECONDS = 0.1;
const STRAY = STRAY_SECONDS * RATE;
/**
 * How long before the sample wanted a decode has to begin, in samples. A
 * packet of AAC needs the one before it to decode, so the first out is wrong.
 */
const WARM_UP = 2 * PACKET;

/** Where to begin decoding a track so that it is placed as the rule says. Places are in samples. */
export interface AudioStart {
  /** Where ffmpeg seeks to before it decodes, as it stamps the track. Null to decode from the start of the recording. */
  seek: number | null;
  /** Where the first sample decoded sits, counted from the seek. */
  origin: number;
  /** How many samples are decoded before the one wanted. */
  skip: number;
}

/**
 * Where to begin decoding a track to have its audio from `frame` on, counted in
 * samples from the start of the recording. `stamps` is when each of its
 * packets is stamped, as `readAudioStamps` gives it. Without them the decode
 * begins at the start of the recording, which is always right and takes longer.
 *
 * `lead` is how many samples more are decoded before the one wanted, for a
 * filter to run over first.
 */
export function audioStart(stamps: Float64Array | null | undefined, frame: number, lead = 0): AudioStart {
  let best: AudioStart = { seek: null, origin: 0, skip: frame };
  if (!stamps) return best;
  // Follows the rule packet by packet, as the resampler does. `cursor` is where
  // the next sample goes, and `drop` how many samples of an overlap are still
  // to be left out.
  let cursor = 0;
  let drop = 0;
  for (let p = 0; p < stamps.length; p++) {
    const stamp = stamps[p]!;
    const stray = stamp - cursor + drop;
    if (stray > STRAY) {
      // Silence fills a gap, less what an overlap still had to leave out.
      const eaten = Math.min(drop, stray);
      drop -= eaten;
      cursor += stray - eaten;
    } else if (stray < -STRAY) {
      drop -= stray;
    }
    if (cursor + WARM_UP + lead > frame) break;

    // ffmpeg decodes every packet and then cuts at the seek by the stamps: it
    // leaves out a packet stamped to end by then, and the part before the seek
    // of any other. Between the end of the packet before and the stamp of the
    // packet after, that makes this packet the first out and cuts nothing from
    // a later one. The middle of that stretch is furthest from both. The first
    // packet has none before it, and is reached without a seek.
    const before = stamps[p - 1];
    if (before !== undefined && drop === 0) {
      const from = before + PACKET;
      const to = Math.min(stamps[p + 1] ?? Infinity, stamp + PACKET - 1);
      if (to - from >= 2) {
        const seek = Math.floor((from + to) / 2);
        const first = cursor + Math.max(0, seek - stamp);
        best = { seek, origin: first - seek, skip: frame - first };
      }
    }

    const dropped = Math.min(drop, PACKET);
    drop -= dropped;
    cursor += PACKET - dropped;
  }
  return best;
}

/** The seek that begins a decode at `at`, as an option for the input it comes before. */
const seekArgs = (at: AudioStart): string[] => (at.seek === null ? [] : ["-ss", (at.seek / RATE).toFixed(6)]);

/**
 * The filters that place a decoded track by the rule and leave its audio from
 * the sample wanted on: `frames` samples of it, or all there is.
 *
 * The resampler is told where the first sample sits, and moves the track only
 * for a stamp that is more than `STRAY_SECONDS` out. What comes out is then
 * counted, not stamped, so the samples before the one wanted are cut by number.
 *
 * `filter` goes in before the cut, so that it has been over the samples that
 * lead up to the first one kept. It starts cold where the preview's does, its
 * `lead` before that sample or at the start of the recording, so the two give
 * the same samples from the first.
 */
function placed(at: AudioStart, frames?: number, filter?: Filter): string[] {
  const chain = [`aresample=${RATE}:min_comp=${STRAY_SECONDS}:min_hard_comp=${STRAY_SECONDS}:first_pts=${at.origin}`];
  /** How many of the samples before the one wanted are still there at the cut: those the filter runs over. */
  const run = filter ? Math.min(at.skip, filter.lead) : at.skip;
  if (at.skip > run) chain.push(`atrim=start_sample=${at.skip - run}`);
  if (filter) chain.push(...filter.sections.map(biquad));
  if (run === 0 && frames === undefined) return chain;
  const end = frames === undefined ? "" : `:end_sample=${run + frames}`;
  // The cut leaves each sample stamped as it was. The first one left is the start of what is made.
  return [...chain, `atrim=start_sample=${run}${end}`, "asetpts=N/SR/TB"];
}

/**
 * Decode one audio track to raw interleaved stereo f32le @ 48 kHz on stdout.
 * Float, like the export's own filter graph, so peaks a recording carries above
 * full scale reach the preview mix exactly as they reach the export mix.
 *
 * `start` begins that many seconds into the clip instead, for a clip too long
 * to decode whole. The first sample out is the one a decode of the whole track
 * has there. `stamps` is the track's, and saves decoding everything before it.
 */
export function pcmArgs(
  input: string,
  track: number,
  channels: number,
  start = 0,
  stamps?: Float64Array | null,
): string[] {
  const at = audioStart(stamps, Math.round(start * RATE));
  const chain = [...toStereo(channels), ...placed(at)].join(",");
  // oxfmt-ignore
  return [
    "-v", "error", "-nostdin",
    ...seekArgs(at),
    "-i", input,
    "-map", `0:a:${track}`,
    "-af", chain,
    "-f", "f32le", "-acodec", "pcm_f32le", "-ac", "2", "-ar", String(RATE),
    "pipe:1",
  ];
}

/**
 * The export mix: per track stereo -> placed, (filtered) -> (mono) -> gain,
 * then an unnormalized sum. Each track is read from an input of its own, after the
 * video's, which begins where `starts` says. `frames` is how long the mix is.
 */
function mixGraph(tracks: GraphTrack[], starts: AudioStart[], frames: number): { graph: string; out: string } {
  const parts: string[] = [];
  const labels: string[] = [];
  tracks.forEach((t, i) => {
    const chain = [...toStereo(t.channels), ...placed(starts[i]!, frames, t.filter)];
    if (t.mono) chain.push(MONO);
    chain.push(`volume=${t.gain.toFixed(8)}`);
    parts.push(`[${i + 1}:a:${i}]${chain.join(",")}[t${i}]`);
    labels.push(`[t${i}]`);
  });
  const only = tracks.length === 1 ? parts[0] : undefined;
  if (only) return { graph: only.replace(/\[t0\]$/, "[mix]"), out: "[mix]" };
  parts.push(`${labels.join("")}amix=inputs=${tracks.length}:normalize=0:dropout_transition=0:duration=longest[mix]`);
  return { graph: parts.join(";"), out: "[mix]" };
}

/** The encoders worth trying for one clip, best first. `available` is what works on this machine, best first. */
export function encoderLadder(available: EncoderId[], pixFmt: string): EncoderId[] {
  // Decoding on the GPU too keeps frames in VRAM end to end; it only works
  // for plain 8-bit 4:2:0, so anything else decodes on the CPU instead.
  const gpuDecode = available.includes("nvenc") && /^(yuv420p|yuvj420p|nv12)$/.test(pixFmt);
  return gpuDecode ? ["nvenc-cuda", ...available] : available;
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

/**
 * The tags an export carries, which are the only record of where it came from.
 * The times are seconds into the recording, to the millisecond.
 */
export const CLIP_TAGS = { source: "clippet_source", start: "clippet_in", end: "clippet_out" } as const;

/**
 * Tags a ShadowPlay recording carries that describe its own container. Copied
 * into an export they would misdescribe it, so the export blanks them.
 */
const CONTAINER_TAGS = ["major_brand", "minor_version", "compatible_brands"];

export interface ExportArgs {
  input: string;
  output: string;
  start: number;
  duration: number;
  tracks: GraphTrack[];
  encoder: EncoderId;
  /** The recording's file name, for the export's source tag. */
  source: string;
  /**
   * When the packets of each track are stamped, by track, as `readAudioStamps`
   * gives them. A track without them is decoded from the start of the
   * recording, which makes the same clip and takes longer.
   */
  stamps?: readonly (Float64Array | null)[];
}

export function exportArgs(o: ExportArgs): string[] {
  const args = ["-hide_banner", "-nostdin", "-y"];
  if (o.encoder === "nvenc-cuda") args.push("-hwaccel", "cuda", "-hwaccel_output_format", "cuda");
  args.push("-ss", o.start.toFixed(6), "-t", o.duration.toFixed(6), "-i", o.input);
  if (o.tracks.length) {
    // The video is cut by its stamps. A track of audio is cut by the count of
    // its samples, and from a seek of its own, so each is an input by itself.
    const frames = Math.round(o.duration * RATE);
    const starts = o.tracks.map((t, i) => audioStart(o.stamps?.[i], Math.round(o.start * RATE), t.filter?.lead));
    for (const at of starts) args.push(...seekArgs(at), "-i", o.input);
    const { graph, out } = mixGraph(o.tracks, starts, frames);
    args.push("-filter_complex", graph, "-map", "0:v:0", "-map", out);
  } else {
    args.push("-map", "0:v:0", "-an");
  }
  args.push(...videoArgs(o.encoder));
  if (o.tracks.length) args.push("-c:a", "aac", "-aac_coder", "twoloop", "-q:a", "8", "-ar", String(RATE), "-ac", "2");
  // oxfmt-ignore
  args.push(
    "-map_metadata", "0",
    ...CONTAINER_TAGS.flatMap((tag) => ["-metadata", `${tag}=`]),
    "-metadata", `${CLIP_TAGS.source}=${o.source}`,
    "-metadata", `${CLIP_TAGS.start}=${o.start.toFixed(3)}`,
    "-metadata", `${CLIP_TAGS.end}=${(o.start + o.duration).toFixed(3)}`,
    // mp4 keeps a tag only if it has a slot for the name. `use_metadata_tags` writes
    // the tags in the layout that takes any name, which is what keeps Clippet's own.
    "-movflags", "+faststart+use_metadata_tags",
    "-progress", "pipe:1", "-stats_period", "0.25", "-nostats",
    "-f", "mp4", o.output,
  );
  return args;
}
