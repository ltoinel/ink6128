/** Receives the sync signals, which drive the Gate Array and the monitor. */
export interface CrtcListener {
  hsyncStart(): void;
  hsyncEnd(): void;
  vsyncStart(): void;
  vsyncEnd(): void;
}

/** CRTC register numbers. */
const enum Reg {
  HorizontalTotal = 0,
  HorizontalDisplayed = 1,
  HorizontalSyncPosition = 2,
  SyncWidths = 3,
  VerticalTotal = 4,
  VerticalTotalAdjust = 5,
  VerticalDisplayed = 6,
  VerticalSyncPosition = 7,
  MaxRasterAddress = 9,
  DisplayStartHigh = 12,
  DisplayStartLow = 13,
}

const REGISTER_COUNT = 18;
/** Registers 0-15 are writable; 16-17 are the read-only light pen address. */
const WRITABLE_REGISTERS = 16;
/** Registers 12-17 can be read back; the others read as zero. */
const FIRST_READABLE_REGISTER = 12;
/** Number of significant bits of each register. */
const REGISTER_MASKS = [
  0xff, 0xff, 0xff, 0xff, 0x7f, 0x1f, 0x7f, 0x7f, 0xff, 0x1f, 0x7f, 0x1f, 0x3f, 0xff, 0x3f, 0xff, 0x3f, 0xff,
];
/** Values programmed by the CPC firmware for a 50 Hz screen. */
const FIRMWARE_DEFAULTS = [63, 40, 46, 0x8e, 38, 0, 25, 30, 0, 7, 0, 0, 0x30, 0, 0, 0];
/** A VSYNC width of 0 in register 3 means 16 lines. */
const MAX_VSYNC_LINES = 16;
const MA_MASK = 0x3fff;

/**
 * Motorola 6845 CRT Controller, as fitted to the CPC ("type 0", HD6845S).
 *
 * It only counts: characters along a line, raster lines within a character
 * row and rows within a frame. From those counters it derives the video
 * memory address (MA/RA), the display enable signal and the sync pulses.
 * clock() must be called once per microsecond (the CPC's 1 MHz character clock).
 */
export class Crtc {
  readonly regs = new Uint8Array(REGISTER_COUNT);
  private selected = 0;

  /** Character position along the scanline. */
  private column = 0;
  /** Character row within the frame. */
  private row = 0;
  /** Raster line within the character row. */
  private raster = 0;
  /** Memory address of the first character of the current row. */
  private rowAddress = 0;
  /** True during the extra lines of register 5, after the last character row. */
  private inVerticalAdjust = false;
  private adjustLine = 0;

  hsync = false;
  vsync = false;
  private hsyncElapsed = 0;
  private vsyncElapsed = 0;

  constructor(private readonly listener: CrtcListener) {
    this.regs.set(FIRMWARE_DEFAULTS);
    this.reset();
  }

  reset(): void {
    this.column = this.row = this.raster = 0;
    this.inVerticalAdjust = false;
    this.hsync = this.vsync = false;
    this.rowAddress = this.displayStart;
  }

  selectRegister(register: number): void {
    this.selected = register & 0x1f;
  }

  writeRegister(value: number): void {
    if (this.selected < WRITABLE_REGISTERS) {
      this.regs[this.selected] = value & REGISTER_MASKS[this.selected];
    }
  }

  get selectedRegister(): number {
    return this.selected;
  }

  /** Loads all registers (from a snapshot) and restarts the frame. */
  restore(regs: ArrayLike<number>, selected: number): void {
    for (let r = 0; r < WRITABLE_REGISTERS; r++) this.regs[r] = regs[r] & REGISTER_MASKS[r];
    this.selected = selected & 0x1f;
    this.reset();
  }

  readRegister(): number {
    const readable = this.selected >= FIRST_READABLE_REGISTER && this.selected < REGISTER_COUNT;
    return readable ? this.regs[this.selected] : 0;
  }

  /** Memory address (MA13-0) of the character being displayed. */
  get ma(): number {
    return (this.rowAddress + this.column) & MA_MASK;
  }

  /** Raster address (RA4-0): the scanline within the character row. */
  get ra(): number {
    return this.raster;
  }

  /** True inside the active display area; false in the border. */
  get displayEnabled(): boolean {
    return (
      this.column < this.regs[Reg.HorizontalDisplayed] &&
      this.row < this.regs[Reg.VerticalDisplayed] &&
      !this.inVerticalAdjust
    );
  }

  /** Advances by one character clock (1 µs). */
  clock(): void {
    if (this.hsync && ++this.hsyncElapsed >= this.hsyncWidth) {
      this.hsync = false;
      this.listener.hsyncEnd();
    }

    if (this.column === this.regs[Reg.HorizontalTotal]) {
      this.column = 0;
      this.nextLine();
    } else {
      this.column = (this.column + 1) & 0xff;
    }

    // A width of 0 produces no HSYNC at all on this CRTC type.
    if (this.column === this.regs[Reg.HorizontalSyncPosition] && !this.hsync && this.hsyncWidth > 0) {
      this.hsync = true;
      this.hsyncElapsed = 0;
      this.listener.hsyncStart();
    }
  }

  private get displayStart(): number {
    return ((this.regs[Reg.DisplayStartHigh] << 8) | this.regs[Reg.DisplayStartLow]) & MA_MASK;
  }

  private get hsyncWidth(): number {
    return this.regs[Reg.SyncWidths] & 0x0f;
  }

  private get vsyncHeight(): number {
    return this.regs[Reg.SyncWidths] >> 4 || MAX_VSYNC_LINES;
  }

  private nextLine(): void {
    if (this.vsync && ++this.vsyncElapsed >= this.vsyncHeight) {
      this.vsync = false;
      this.listener.vsyncEnd();
    }

    if (this.inVerticalAdjust) {
      if (++this.adjustLine >= this.regs[Reg.VerticalTotalAdjust]) this.nextFrame();
      else this.raster = (this.raster + 1) & 0x1f;
    } else if (this.raster === this.regs[Reg.MaxRasterAddress]) {
      this.nextRow();
    } else {
      this.raster = (this.raster + 1) & 0x1f;
    }

    const atSyncRow = this.row === this.regs[Reg.VerticalSyncPosition] && this.raster === 0;
    if (atSyncRow && !this.vsync && !this.inVerticalAdjust) {
      this.vsync = true;
      this.vsyncElapsed = 0;
      this.listener.vsyncStart();
    }
  }

  private nextRow(): void {
    this.raster = 0;
    this.rowAddress = (this.rowAddress + this.regs[Reg.HorizontalDisplayed]) & MA_MASK;
    if (this.row !== this.regs[Reg.VerticalTotal]) {
      this.row = (this.row + 1) & 0x7f;
    } else if (this.regs[Reg.VerticalTotalAdjust] > 0) {
      this.inVerticalAdjust = true;
      this.adjustLine = 0;
    } else {
      this.nextFrame();
    }
  }

  private nextFrame(): void {
    this.inVerticalAdjust = false;
    this.row = 0;
    this.raster = 0;
    this.rowAddress = this.displayStart;
  }
}
