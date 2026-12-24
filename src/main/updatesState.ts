import type { UpdateStatus } from "@shared/types";

// What is known about updating the app, and what each thing that happens makes
// of it. Nothing here changes what it is given. updates.ts keeps what is known
// and carries the decisions out.

export interface Updates {
  status: UpdateStatus;
  /** An export is running. */
  exporting: boolean;
}

/** How long a copy that is left open waits before it looks for a release again. */
export const LOOKS_EVERY_MS = 60 * 60 * 1000;

export type Happened =
  /** At launch, each time `LOOKS_EVERY_MS` has passed, and from "Check for updates" in the settings. */
  | { what: "check asked" }
  | { what: "found"; version: string }
  | { what: "none found" }
  | { what: "downloaded"; version: string }
  | { what: "failed" }
  | { what: "export started" }
  | { what: "export over" }
  | { what: "restart asked" };

export interface Step {
  /** Its `status` is the same object as before unless the status changed. */
  known: Updates;
  /** Look for a newer release now. */
  check: boolean;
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

/** What is known when the app starts. */
export function atStart(looks: boolean): Updates {
  return { status: { state: looks ? "unchecked" : "off" }, exporting: false };
}

export function step(known: Updates, happened: Happened): Step {
  const stay: Step = { known, check: false, restart: false };
  const now = (status: UpdateStatus): Step => ({ ...stay, known: { ...known, status } });
  const { state } = known.status;
  // A copy that does not update itself takes no notice of anything about an update.
  const off = state === "off";

  switch (happened.what) {
    case "export started":
      return { ...stay, known: { ...known, exporting: true } };
    case "export over":
      return { ...stay, known: { ...known, exporting: false } };
    case "restart asked":
      // A restart would throw the running export away, so it is not done. The update waits to be asked for again.
      return { ...stay, restart: state === "ready" && !known.exporting };
    case "check asked":
      // Not while one is under way, and not once a version is waiting to go in.
      if (state !== "unchecked" && state !== "current" && state !== "failed") return stay;
      return { ...now({ state: "checking" }), check: true };
    case "found":
      // It is downloaded straight away.
      return off || state === "ready" ? stay : now({ state: "downloading", version: happened.version });
    case "none found":
      return state === "checking" ? now({ state: "current" }) : stay;
    case "downloaded":
      return off ? stay : now({ state: "ready", version: happened.version });
    case "failed":
      // A version that is already downloaded stays ready.
      return state === "checking" || state === "downloading" ? now({ state: "failed" }) : stay;
  }
}
