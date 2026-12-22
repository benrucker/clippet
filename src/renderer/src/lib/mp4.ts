// Reads where each frame of a recording's video is in its mp4 file, so that one
// frame can be fetched and decoded without the <video> element. It knows only
// what a ShadowPlay recording holds: H.264, stored in the order it is shown.
// ffprobe can list the same, but it reads through the whole recording to do it.
//
// mp4box.ts has what an mp4 file is made of, and reads its boxes.

import { childBoxes, findBox, readMoov, sampleTicks, tracksOf, type ReadBytes } from "@shared/mp4box";

/** What it takes to fetch and decode any frame. Frames are numbered from 0 in the order they are shown. */
export interface FrameTable {
  /** For `VideoDecoder.configure`. */
  codec: string;
  description: Uint8Array;
  width: number;
  height: number;
  /** When each frame is shown, in seconds, in order. */
  time: Float64Array;
  /** Where each frame's data starts in the file, in bytes. */
  offset: Float64Array;
  /** The length of each frame's data, in bytes. */
  size: Uint32Array;
  /** The numbers of the frames that decode by themselves, in order. */
  keyFrames: Uint32Array;
}

const hex = (n: number): string => n.toString(16).padStart(2, "0");

/**
 * `readBytes` reads `length` bytes of the file, starting at `from`. Null when
 * the video is not laid out the way ShadowPlay does it.
 */
export async function readFrameTable(readBytes: ReadBytes): Promise<FrameTable | null> {
  const moov = await readMoov(readBytes);
  return moov && parseFrameTable(moov);
}

/** `moov` is what the box of that name holds. */
function parseFrameTable(moov: DataView): FrameTable | null {
  // The first track that holds video.
  const mdia = tracksOf(moov, "vide")[0]?.mdia;
  const mdhd = mdia && findBox(mdia, "mdhd");
  const stbl = mdia && findBox(mdia, "minf", "stbl");
  if (!mdhd || !stbl) return null;

  // The tables of the video track: `stsd` is how to set the decoder up, `stts`
  // how long frames last, `stsz` their sizes, `stss` which are key frames, and
  // `stsc` with `stco` or `co64` where they are. The first 4 bytes of each are
  // a version and flags.
  const stsd = findBox(stbl, "stsd");
  const stts = findBox(stbl, "stts");
  const stsz = findBox(stbl, "stsz");
  const stsc = findBox(stbl, "stsc");
  const stss = findBox(stbl, "stss");
  const stco = findBox(stbl, "stco");
  const co64 = findBox(stbl, "co64");
  const chunkOffsets = stco ?? co64;
  // `ctts` means frames are shown in another order than they are stored in.
  if (!stsd || !stts || !stsz || !stsc || !stss || !chunkOffsets || findBox(stbl, "ctts")) return null;

  // `avc1` means H.264. `avcC` is what its decoder needs to know before the first frame.
  const entry = childBoxes(stsd, 8)[0];
  if (entry?.type !== "avc1") return null;
  // Its fixed fields take 78 bytes. Boxes follow them.
  const avcC = childBoxes(entry.body, 78).find((b) => b.type === "avcC")?.body;
  if (!avcC) return null;

  const frameCount = stsz.getUint32(8);
  const fixedSize = stsz.getUint32(4);
  const size = new Uint32Array(frameCount);
  for (let i = 0; i < frameCount; i++) size[i] = fixedSize || stsz.getUint32(12 + 4 * i);

  // Times are in ticks, and `timescale` is how many there are to a second.
  const timescale = mdhd.getUint32(mdhd.getUint8(0) === 1 ? 20 : 12);
  const time = sampleTicks(stts, frameCount).map((ticks) => ticks / timescale);

  // Frames are stored in chunks, one after another. `stco` or `co64` says where
  // each chunk starts. `stsc` lists runs of chunks that hold the same number of
  // frames. It numbers chunks from 1.
  const offset = new Float64Array(frameCount);
  const chunkCount = chunkOffsets.getUint32(4);
  const runCount = stsc.getUint32(4);
  for (let r = 0, i = 0; r < runCount; r++) {
    const lastChunk = r + 1 < runCount ? stsc.getUint32(8 + 12 * (r + 1)) - 1 : chunkCount;
    const framesPerChunk = stsc.getUint32(12 + 12 * r);
    for (let chunk = stsc.getUint32(8 + 12 * r); chunk <= lastChunk; chunk++) {
      let at = co64 ? Number(co64.getBigUint64(8 * chunk)) : chunkOffsets.getUint32(4 + 4 * chunk);
      for (let n = 0; n < framesPerChunk && i < frameCount; n++, i++) {
        offset[i] = at;
        at += size[i] ?? 0;
      }
    }
  }

  // `stss` numbers frames from 1.
  const keyFrames = new Uint32Array(stss.getUint32(4));
  for (let k = 0; k < keyFrames.length; k++) keyFrames[k] = stss.getUint32(8 + 4 * k) - 1;
  if (frameCount === 0 || keyFrames[0] !== 0) return null;

  return {
    codec: `avc1.${hex(avcC.getUint8(1))}${hex(avcC.getUint8(2))}${hex(avcC.getUint8(3))}`,
    description: new Uint8Array(avcC.buffer, avcC.byteOffset, avcC.byteLength).slice(),
    width: entry.body.getUint16(24),
    height: entry.body.getUint16(26),
    time,
    offset,
    size,
    keyFrames,
  };
}
