/**
 * The emulation speed: how much CPC time was run for the real time that went
 * by. DOM-free: the status bar shows what it measures.
 */

/** The speed is measured over periods of a second. */
export const SPEED_PERIOD_MS = 1000;

/** Emulated time over real time, as a percentage, once a measuring period is complete. */
export class SpeedMeter {
  private emulatedMs = 0;
  private realMs = 0;

  /**
   * Counts a frame of the running machine: realMs went by since the previous
   * frame, and the CPC ran emulatedMs of its own time. Returns the speed in
   * percent when a period is complete, otherwise undefined.
   *
   * A gap longer than a whole period (the tab was hidden, so the browser stopped
   * the animation frames) is not a slow CPC: the measurement starts again.
   */
  frame(realMs: number, emulatedMs: number): number | undefined {
    if (realMs > SPEED_PERIOD_MS) {
      this.reset();
      return undefined;
    }
    this.realMs += realMs;
    this.emulatedMs += emulatedMs;
    if (this.realMs < SPEED_PERIOD_MS) return undefined;
    const percent = Math.round((this.emulatedMs / this.realMs) * 100);
    this.reset();
    return percent;
  }

  /** Forgets the period under way: after a pause, the speed is measured afresh. */
  reset(): void {
    this.emulatedMs = this.realMs = 0;
  }
}
