// What an export may be called. The editor checks a name as it is typed and
// the exporter enforces the same rules before writing the file.

/** Characters Windows does not allow in a file name. */
export const INVALID_NAME_CHARS = /[<>:"/\\|?*\u0000-\u001f]/;

export const MAX_NAME_LENGTH = 180;
