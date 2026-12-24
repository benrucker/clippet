import { api } from "./api";

/**
 * What the button that puts a downloaded version in says when it is pointed at. A local
 * build says what it is, because the release takes its place and it is not the same app.
 */
export function restartTitle(version: string): string {
  return api.localBuild ? `Local build. Restart to replace it with v${version}` : `Restart to update to v${version}`;
}
