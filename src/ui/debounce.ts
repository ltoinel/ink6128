/** A debounced action: call it as often as needed, it runs once things settle. */
export interface Debounced {
  (): void;
  /** Runs the pending call now, if there is one (the page is going away). */
  flush(): void;
  /** Drops the pending call, if there is one (what it would save is saved another way). */
  cancel(): void;
}

/** Runs a function at most once per delay, after the last call (to batch disc writes). */
export function debounce(action: () => void, delayMs: number): Debounced {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = (): void => {
    timer = undefined;
    action();
  };
  const call = (): void => {
    clearTimeout(timer);
    timer = setTimeout(run, delayMs);
  };
  return Object.assign(call, {
    flush: (): void => {
      if (timer === undefined) return;
      clearTimeout(timer);
      run();
    },
    cancel: (): void => {
      clearTimeout(timer);
      timer = undefined;
    },
  });
}
