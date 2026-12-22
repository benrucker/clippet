/** Runs `job` once every job asked for before it under the same key has finished, and gives what it gives. */
export type InTurn = <T>(key: string, job: () => Promise<T>) => Promise<T>;

/**
 * Jobs that share a key run one after another, in the order they were asked
 * for, so a later one sees what an earlier one did however long each takes.
 * Jobs under different keys do not wait for each other, and a job that fails
 * does not hold up the next.
 */
export function turns(): InTurn {
  /** The last job asked for under each key, while it has not finished. */
  const last = new Map<string, Promise<void>>();

  return (key, job) => {
    const run = (last.get(key) ?? Promise.resolve()).then(job);
    const settled = run.then(
      () => undefined,
      () => undefined,
    );
    last.set(key, settled);
    void settled.then(() => {
      if (last.get(key) === settled) last.delete(key);
    });
    return run;
  };
}
