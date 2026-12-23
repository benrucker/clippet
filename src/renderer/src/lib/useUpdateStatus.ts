import { useEffect, useState } from "react";
import type { UpdateStatus } from "@shared/types";
import { api } from "./api";

/** How far an update of the app has got. `null` until the app has said. */
export function useUpdateStatus(): UpdateStatus | null {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  useEffect(() => {
    // It may have changed before this window loaded.
    void api
      .updateStatus()
      .then(setStatus)
      .catch(() => undefined);
    return api.onUpdateStatus(setStatus);
  }, []);
  return status;
}
