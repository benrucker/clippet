import { useEffect, useState } from "react";
import { api } from "./api";

/** The version of the app that is downloaded and waiting for a restart, once there is one. */
export function useReadyUpdate(): string | null {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    // It may have been ready before this window loaded.
    void api
      .readyUpdate()
      .then((ready) => ready && setVersion(ready))
      .catch(() => undefined);
    return api.onUpdateReady(setVersion);
  }, []);
  return version;
}
