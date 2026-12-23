/**
 * Runs file system calls on a leash: never more than `limit` at once, and each
 * answered within `ms` or with null. For the recent projects (U.34), some of
 * which may be on a drive that is slow or gone: a call that hangs cannot be
 * cancelled, and holds one of the threads every file operation shares, so a
 * stuck one keeps its slot until it ends, and the slots are fewer than the
 * threads. What has given up waiting is never started. Never rejects.
 *
 * The limit of it: with `limit` calls stuck, nothing else is answered until the
 * system gives one up, healthy files included. For a date and a picture that is
 * the better loss: the alternative holds the threads the maker's saves need.
 */
export function bounded(limit: number, ms: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  const next = (): void => {
    while (running < limit) {
      const start = waiting.shift();
      if (start === undefined) return;
      start();
    }
  };

  return <T>(task: () => Promise<T>): Promise<T | null> =>
    new Promise((resolve) => {
      const start = (): void => {
        running += 1;
        void Promise.resolve()
          .then(task)
          .then(
            (value) => done(value),
            () => done(null),
          )
          .finally(() => {
            running -= 1;
            next();
          });
      };
      const done = (value: T | null): void => {
        clearTimeout(timer);
        resolve(value);
      };
      const timer = setTimeout(() => {
        const at = waiting.indexOf(start);
        if (at >= 0) waiting.splice(at, 1);
        resolve(null);
      }, ms);
      waiting.push(start);
      next();
    });
}
