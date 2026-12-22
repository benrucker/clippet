// The boxes of an mp4 file, and when each packet of its audio is stamped.
//
// An mp4 file is a tree of boxes. Each has a four-letter type and a length, and
// holds data or more boxes. The `moov` box holds the tables that say where and
// when every frame and packet is. ffprobe can list the same, but it reads
// through the whole recording to do it.
//
// Keep this file free of imports, like the other shared files that run under
// Node as they are.

export interface Box {
  type: string;
  /** What the box holds, after its header. */
  body: DataView;
}

/** Reads `length` bytes of a file, starting at `from`. */
export type ReadBytes = (from: number, length: number) => Promise<Uint8Array<ArrayBuffer>>;

const typeAt = (view: DataView, at: number): string =>
  String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));

/** The type of the box at `at`, its whole length in bytes, and the length of its header. */
function boxHeader(view: DataView, at: number): { type: string; size: number; header: number } {
  const size = view.getUint32(at);
  return size === 1
    ? { type: typeAt(view, at + 4), size: Number(view.getBigUint64(at + 8)), header: 16 }
    : { type: typeAt(view, at + 4), size, header: 8 };
}

/** The boxes that follow one another in `view`, starting at `from`. */
export function childBoxes(view: DataView, from = 0): Box[] {
  const found: Box[] = [];
  let at = from;
  while (at + 8 <= view.byteLength) {
    const { type, size, header } = boxHeader(view, at);
    if (size < header || at + size > view.byteLength) break;
    found.push({ type, body: new DataView(view.buffer, view.byteOffset + at + header, size - header) });
    at += size;
  }
  return found;
}

/** The first box down `path`, one level per name. */
export function findBox(view: DataView, ...path: string[]): DataView | null {
  let inside: DataView | undefined = view;
  for (const type of path) inside = inside && childBoxes(inside).find((b) => b.type === type)?.body;
  return inside ?? null;
}

/** What the file's `moov` box holds. Null when the file is not an mp4. Fails when the box is cut off. */
export async function readMoov(readBytes: ReadBytes): Promise<DataView | null> {
  const viewOf = async (from: number, length: number): Promise<DataView> =>
    new DataView((await readBytes(from, length)).buffer);
  // `moov` is one of the file's outermost boxes. ShadowPlay writes it last.
  for (let at = 0; ;) {
    const { type, size, header } = boxHeader(await viewOf(at, 16), 0);
    if (type === "moov") return viewOf(at + header, size - header);
    if (size < header) return null;
    at += size;
  }
}

/** Each track that `hdlr` says is of this kind, `vide` or `soun`, in the file's order: its `trak` box and the `mdia` box in it. */
export function tracksOf(moov: DataView, kind: string): { trak: DataView; mdia: DataView }[] {
  return childBoxes(moov)
    .filter((b) => b.type === "trak")
    .flatMap(({ body: trak }) => {
      const mdia = findBox(trak, "mdia");
      const hdlr = mdia && findBox(mdia, "hdlr");
      return mdia && hdlr && typeAt(hdlr, 8) === kind ? [{ trak, mdia }] : [];
    });
}

/** The time each of a track's `count` samples is stamped with, in the track's own ticks. `stts` holds how long each lasts. */
export function sampleTicks(stts: DataView, count: number): Float64Array {
  const ticks = new Float64Array(count);
  let at = 0;
  for (let e = 0, i = 0; e < stts.getUint32(4); e++) {
    const duration = stts.getUint32(12 + 8 * e);
    for (let n = stts.getUint32(8 + 8 * e); n > 0 && i < count; n--, i++) {
      ticks[i] = at;
      at += duration;
    }
  }
  return ticks;
}

/** The rate ffgraph.ts mixes at. The stamps are only read from a track that is at it already. */
const RATE = 48000;

/**
 * When each packet of one audio track is stamped, in samples from the start of
 * the recording, in order. Null for a track that is not what ShadowPlay
 * records, AAC at 48 kHz with nothing cut from it: its packets may not hold
 * 1024 samples each, which is what ffgraph.ts takes a stamped track to do.
 */
function audioStamps(trak: DataView, mdia: DataView): Float64Array | null {
  const mdhd = findBox(mdia, "mdhd");
  const stbl = findBox(mdia, "minf", "stbl");
  const stsd = stbl && findBox(stbl, "stsd");
  const stts = stbl && findBox(stbl, "stts");
  const stsz = stbl && findBox(stbl, "stsz");
  if (!mdhd || !stsd || !stts || !stsz) return null;

  // Times are in ticks, and `timescale` is how many there are to a second. A tick has to be a sample.
  const timescale = mdhd.getUint32(mdhd.getUint8(0) === 1 ? 20 : 12);
  // `mp4a` means AAC. Its sample rate is 24 bytes in, with 16 bits of fraction after it.
  const entry = childBoxes(stsd, 8)[0];
  if (timescale !== RATE || entry?.type !== "mp4a" || entry.body.getUint16(24) !== RATE) return null;

  // An edit list plays the track from somewhere other than its first packet, or
  // leaves parts out. ShadowPlay writes none. ffmpeg writes one that changes
  // nothing: version 0, one edit, from tick 0.
  const elst = findBox(trak, "edts", "elst");
  if (elst && (elst.getUint8(0) !== 0 || elst.getUint32(4) !== 1 || elst.getUint32(12) !== 0)) return null;

  return sampleTicks(stts, stsz.getUint32(8));
}

/**
 * When each packet of each audio track of a recording is stamped, by track.
 * Empty when the file is not an mp4. See `audioStart` in ffgraph.ts, which is
 * what needs them.
 */
export async function readAudioStamps(readBytes: ReadBytes): Promise<(Float64Array | null)[]> {
  const moov = await readMoov(readBytes);
  if (!moov) return [];
  return tracksOf(moov, "soun").map(({ trak, mdia }) => audioStamps(trak, mdia));
}
