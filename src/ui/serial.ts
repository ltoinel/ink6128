/**
 * Runs asynchronous tasks one after the other: each starts once the one
 * before it has settled, whether it succeeded or failed. A drive's saves go
 * through one, so a save of several steps (the disc taken out, then the one
 * put in) is never interleaved with the next.
 */
export function serialQueue(): <T>(task: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const run = tail.then(task);
    // The next task waits for this one, not for its outcome.
    tail = run.catch(() => undefined);
    return run;
  };
}
