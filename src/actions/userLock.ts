/** The end of each user's queue of jobs. A job's failure never blocks the next one. */
const tails = new Map<number, Promise<void>>();

/** Runs `job` after every job already queued for this user, in this process only (one writer per user). */
export function withUserLock<T>(userId: number, job: () => Promise<T>): Promise<T> {
  const run = (tails.get(userId) ?? Promise.resolve()).then(job);
  const tail = run.then(
    () => {},
    () => {},
  );
  tails.set(userId, tail);
  void tail.then(() => {
    if (tails.get(userId) === tail) tails.delete(userId);
  });
  return run;
}
