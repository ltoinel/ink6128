/** Number of pens: 16 colour pens plus the border. */
const PEN_COUNT = 17;
export const BORDER_PEN = 16;
/** Hardware colour 20 is black, the state of every pen after a reset. */
const HARDWARE_BLACK = 0x14;
/** The Gate Array raises an interrupt every 52 scanlines (300 Hz). */
const LINES_PER_INTERRUPT = 52;
/** Number of HSYNCs after VSYNC start at which the line counter resynchronises. */
const VSYNC_RESYNC_DELAY = 2;
/** On resync, an interrupt is only raised if the counter got at least this far. */
const RESYNC_INTERRUPT_THRESHOLD = 32;

/** What the Gate Array drives on the rest of the machine. */
export interface GateArrayHost {
  setInterrupt(asserted: boolean): void;
  setRomEnabled(lower: boolean, upper: boolean): void;
}

/**
 * Amstrad Gate Array 40010: palette, screen mode, ROM paging and the
 * raster interrupt generator.
 */
export class GateArray {
  /** Hardware colour number (0-31) of each pen; index 16 is the border. */
  readonly inks = new Uint8Array(PEN_COUNT);
  /** Screen mode currently being displayed. */
  mode = 1;

  private selectedPen = 0;
  /** Mode requested by software; it takes effect at the next HSYNC. */
  private requestedMode = 1;
  private lineCounter = 0;
  private vsyncResync = 0;

  constructor(private readonly host: GateArrayHost) {
    this.reset();
  }

  reset(): void {
    this.inks.fill(HARDWARE_BLACK);
    this.selectedPen = 0;
    this.mode = this.requestedMode = 1;
    this.lineCounter = 0;
    this.vsyncResync = 0;
    this.host.setInterrupt(false);
    this.host.setRomEnabled(true, true);
  }

  /** Handles a write to the Gate Array port; bits 7-6 select the function. */
  write(value: number): void {
    switch (value >> 6) {
      case 0:
        this.selectedPen = value & 0x10 ? BORDER_PEN : value & 0x0f;
        break;
      case 1:
        this.inks[this.selectedPen] = value & 0x1f;
        break;
      case 2:
        this.requestedMode = value & 3;
        this.host.setRomEnabled((value & 0x04) === 0, (value & 0x08) === 0);
        if (value & 0x10) {
          this.lineCounter = 0;
          this.host.setInterrupt(false);
        }
        break;
      default:
        // Function 3 is the 6128 RAM banking register, decoded by the PAL.
        break;
    }
  }

  /** The CPU accepted the interrupt: clear it and bit 5 of the line counter. */
  acknowledgeInterrupt(): void {
    this.host.setInterrupt(false);
    this.lineCounter &= 0x1f;
  }

  hsyncStart(): void {
    this.mode = this.requestedMode;
  }

  hsyncEnd(): void {
    this.lineCounter++;
    if (this.vsyncResync > 0 && --this.vsyncResync === 0) {
      // Resynchronise with the frame without raising two interrupts too close together.
      if (this.lineCounter >= RESYNC_INTERRUPT_THRESHOLD) this.host.setInterrupt(true);
      this.lineCounter = 0;
    }
    if (this.lineCounter >= LINES_PER_INTERRUPT) {
      this.lineCounter = 0;
      this.host.setInterrupt(true);
    }
  }

  vsyncStart(): void {
    this.vsyncResync = VSYNC_RESYNC_DELAY;
  }
}
