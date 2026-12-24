import type { UpdateStatus } from "@shared/types";

// What is known about updating the app, and what each thing that happens makes
// of it. Nothing here changes what it is given. updates.ts keeps what is known
// and carries the decisions out.

export interface Updates {
  status: UpdateStatus;
  /** This copy's own version, such as "1.2.0". Only a release with a higher one is taken. */
  version: string;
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
 * An installed copy looks for updates, whoever built it. A copy run from source
 * does not: it is not installed, so a release has nothing of its own to replace.
 */
export function looksForUpdates(build: { packaged: boolean }): boolean {
  return build.packaged;
}

/**
 * A copy the release workflow did not build. A release that replaces it takes
 * away whatever it held that was not released, so it says what it is.
 */
export function isLocalBuild(build: { release: boolean }): boolean {
  return !build.release;
}

/** The numbers of a version such as "1.2.0", or `null` for anything else. */
function numbers(version: string): [number, number, number] | null {
  const found = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  return found ? [Number(found[1]), Number(found[2]), Number(found[3])] : null;
}

/**
 * Whether `version` is a higher number than `own`. An equal or a lower one is
 * not, and nor is one that cannot be read: a copy is never replaced by a release
 * that is not known to be newer than it.
 */
export function isNewer(version: string, own: string): boolean {
  const theirs = numbers(version);
  const ours = numbers(own);
  if (!theirs || !ours) return false;
  const [major, minor, patch] = theirs;
  const [ownMajor, ownMinor, ownPatch] = ours;
  if (major !== ownMajor) return major > ownMajor;
  if (minor !== ownMinor) return minor > ownMinor;
  return patch > ownPatch;
}

/** What is known when the app starts. */
export function atStart(copy: { looks: boolean; version: string }): Updates {
  return { status: { state: copy.looks ? "unchecked" : "off" }, version: copy.version, exporting: false };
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
      if (off || state === "ready") return stay;
      // A release that is no newer is the same as none.
      if (!isNewer(happened.version, known.version)) return state === "checking" ? now({ state: "current" }) : stay;
      // It is downloaded straight away.
      return now({ state: "downloading", version: happened.version });
    case "none found":
      return state === "checking" ? now({ state: "current" }) : stay;
    case "downloaded":
      return off || !isNewer(happened.version, known.version)
        ? stay
        : now({ state: "ready", version: happened.version });
    case "failed":
      // A version that is already downloaded stays ready.
      return state === "checking" || state === "downloading" ? now({ state: "failed" }) : stay;
  }
}
