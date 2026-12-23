// What is known about updating the app, and what each thing that happens makes
// of it. Nothing here changes what it is given. updates.ts keeps what is known
// and carries the decisions out.

export interface Updates {
  /** The version that has been downloaded. It is put in when the app next quits. */
  ready: string | null;
  /** An export is running. */
  exporting: boolean;
}

export const NOTHING_KNOWN: Updates = { ready: null, exporting: false };

export type Happened =
  | { what: "downloaded"; version: string }
  | { what: "export started" }
  | { what: "export over" }
  | { what: "restart asked" };

export interface Step {
  known: Updates;
  /** A version to tell the window about, now that it is ready. */
  announce: string | null;
  /** Quit, put the new version in, and open it. */
  restart: boolean;
}

/**
 * Only an installed copy that the release workflow built looks for updates. A
 * copy built on this machine would otherwise replace itself with the latest
 * release, which can be older than it.
 */
export function looksForUpdates(build: { packaged: boolean; release: boolean }): boolean {
  return build.packaged && build.release;
}

export function step(known: Updates, happened: Happened): Step {
  switch (happened.what) {
    case "downloaded":
      return { known: { ...known, ready: happened.version }, announce: happened.version, restart: false };
    case "export started":
      return { known: { ...known, exporting: true }, announce: null, restart: false };
    case "export over":
      return { known: { ...known, exporting: false }, announce: null, restart: false };
    case "restart asked":
      // A restart would throw the running export away, so it is not done. The update still goes in at the next quit.
      return { known, announce: null, restart: known.ready !== null && !known.exporting };
  }
}
