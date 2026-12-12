/**
 * A command typed once the CPC has started, e.g. RUN"GAME after a reset.
 * DOM-free: the page calls frame() once per CPC frame.
 */

/** Frames from a reset to BASIC's prompt, after which typed keys are taken (1.5 s at 50 Hz). */
export const BOOT_FRAMES = 75;

export class BootCommand {
  private pending: { frames: number; text: string } | undefined;

  /** Whether a command waits to be typed. */
  get waiting(): boolean {
    return this.pending !== undefined;
  }

  /** Types the command, followed by RETURN, once the given number of frames has passed. */
  schedule(command: string, frames = BOOT_FRAMES): void {
    this.pending = { frames, text: `${command}\n` };
  }

  /** Drops the command (the machine was reset by hand, or started otherwise). */
  cancel(): void {
    this.pending = undefined;
  }

  /** One CPC frame has passed: returns the text to type when its time has come. */
  frame(): string | undefined {
    if (!this.pending || --this.pending.frames > 0) return undefined;
    const { text } = this.pending;
    this.pending = undefined;
    return text;
  }
}
