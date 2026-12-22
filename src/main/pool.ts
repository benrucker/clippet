/**
 * A limit on how many jobs run at once. The returned function runs `job` once
 * one of the `size` slots is free, and resolves or rejects as the job does.
 *
 * Of the jobs waiting, the newest goes first: whatever was asked for last is
 * what the user is looking at now.
 */
export function pool(size: number): <T>(job: () => Promise<T>) => Promise<T> {
  const queue: (() => Promise<void>)[] = [];
  let active = 0;

  const pump = (): void => {
    while (active < size && queue.length) {
      const job = queue.pop()!;
      active++;
      void job().finally(() => {
        active--;
        pump();
      });
    }
  };

  return <T>(job: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      queue.push(() => job().then(resolve, reject));
      pump();
    });
}

/**
 * One run of a job for a key at a time. The returned function starts `job`
 * unless one for `key` is under way, and then gives that one's promise instead.
 * Nothing is kept once the job is over.
 */
export function oneAtATime<T>(): (key: string, job: () => Promise<T>) => Promise<T> {
  const underWay = new Map<string, Promise<T>>();
  return (key, job) => {
    const running = underWay.get(key);
    if (running) return running;
    const started = job().finally(() => underWay.delete(key));
    underWay.set(key, started);
    return started;
  };
}
