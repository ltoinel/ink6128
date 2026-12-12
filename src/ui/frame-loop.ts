/**
 * The page's animation loop with an error guard: an exception in one frame
 * stops the loop and is reported once, instead of leaving a frozen screen
 * with the error only in the console. DOM-free: the page passes
 * requestAnimationFrame as the scheduler.
 */

export type FrameStep = (now: number) => void;
export type FrameScheduler = (callback: FrameStep) => void;

export class FrameLoop {
  private running = false;
  /** A tick waits for the scheduler: start() after stop() must not add a second loop. */
  private pending = false;

  constructor(
    private readonly step: FrameStep,
    private readonly schedule: FrameScheduler,
    private readonly onError: (error: unknown) => void,
  ) {}

  /** Whether frames are being run. */
  get active(): boolean {
    return this.running;
  }

  /** Runs a frame at each tick of the scheduler, until stop() or an error. */
  start(): void {
    if (this.running) return;
    this.running = true;
    if (!this.pending) this.next();
  }

  stop(): void {
    this.running = false;
  }

  private next(): void {
    this.pending = true;
    this.schedule(this.tick);
  }

  private readonly tick = (now: number): void => {
    this.pending = false;
    if (!this.running) return;
    try {
      this.step(now);
    } catch (error) {
      this.running = false;
      this.onError(error);
      return;
    }
    this.next();
  };
}
