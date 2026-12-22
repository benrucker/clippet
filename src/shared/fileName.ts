// What an export may be called. The editor checks a name as it is typed and
// the exporter enforces the same rules before writing the file.

/** Characters Windows does not allow in a file name. */
// oxlint-disable-next-line no-control-regex -- control characters are among the ones Windows forbids
export const INVALID_NAME_CHARS = /[<>:"/\\|?*\u0000-\u001f]/;

export const MAX_NAME_LENGTH = 180;

/**
 * The name the exporter gives a file for the name that was asked for: without
 * the characters Windows forbids, and without dots or spaces at its end. Empty
 * when nothing usable is left, or when Windows keeps the name for a device.
 */
export function sanitizeName(name: string): string {
  const cleaned = name
    .replace(new RegExp(INVALID_NAME_CHARS, "g"), "")
    .replace(/[. ]+$/, "")
    .trim()
    .slice(0, MAX_NAME_LENGTH);
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(cleaned) ? "" : cleaned;
}
