// What an export may be called. The editor checks a name as it is typed and
// the exporter enforces the same rules before writing the file.

/** Characters Windows does not allow in a file name. */
// oxlint-disable-next-line no-control-regex -- control characters are among the ones Windows forbids
export const INVALID_NAME_CHARS = /[<>:"/\\|?*\u0000-\u001f]/;

export const MAX_NAME_LENGTH = 180;
