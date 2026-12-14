/** Receives the sync signals, which drive the Gate Array and the monitor. */
export interface CrtcListener {
  hsyncStart(): void;
  hsyncEnd(): void;
  vsyncStart(): void;
  vsyncEnd(): void;
}

/**
 * The CRTC chips Amstrad fitted, numbered as the CPC community does:
 * 0 = Hitachi HD6845S / UMC UM6845, 1 = UMC UM6845R, 2 = Motorola MC6845,
 * 3 = AMS40489 (the CRTC inside the 6128 Plus ASIC), 4 = AMS40226 (pre-ASIC).
 * They count the same way but differ in details that demos and copy
 * protections rely on, or use to find out which one they run on.
 */
export type CrtcType = 0 | 1 | 2 | 3 | 4;

export const CRTC_TYPES: readonly CrtcType[] = [0, 1, 2, 3, 4];

/**
 * Both type 0 and type 1 were fitted to CPC 6128s, depending on the production
 * batch. Type 0 is the default: it is the HD6845S the CPC was designed around,
 * the chip this emulator has always modelled (so snapshots and software tested
 * here keep behaving the same), and the one whose behaviour is best documented.
 */
export const DEFAULT_CRTC_TYPE: CrtcType = 0;

/** Parses a CRTC type given as text ("0" to "4"); undefined when it is not one. */
export function parseCrtcType(text: string | null | undefined): CrtcType | undefined {
  if (text === null || text === undefined || !/^\s*[0-4]\s*$/.test(text)) return undefined;
  return Number(text) as CrtcType;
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
  InterlaceAndSkew = 8,
  MaxRasterAddress = 9,
  DisplayStartHigh = 12,
  DisplayStartLow = 13,
  CursorHigh = 14,
}

const REGISTER_COUNT = 18;
/** Registers 0-15 are writable; 16-17 are the read-only light pen address. */
const WRITABLE_REGISTERS = 16;
/** Number of significant bits of each register. */
const REGISTER_MASKS = [
  0xff, 0xff, 0xff, 0xff, 0x7f, 0x1f, 0x7f, 0x7f, 0xff, 0x1f, 0x7f, 0x1f, 0x3f, 0xff, 0x3f, 0xff, 0x3f, 0xff,
];
/** Values programmed by the CPC firmware for a 50 Hz screen. */
const FIRMWARE_DEFAULTS = [63, 40, 46, 0x8e, 38, 0, 25, 30, 0, 7, 0, 0, 0x30, 0, 0, 0];
/** A VSYNC lasts 16 lines when register 3 asks for 0, and always on types 1 and 2. */
const MAX_VSYNC_LINES = 16;
/** On types 2, 3 and 4 an HSYNC width of 0 in register 3 means 16 characters. */
const MAX_HSYNC_CHARS = 16;
const MA_MASK = 0x3fff;
/** Type 1 status register, bit 5: the CRTC is in the vertical border. */
const STATUS_VERTICAL_BLANKING = 0x20;
/** A read from a port no chip drives returns the floating bus. */
const FLOATING_BUS = 0xff;

/**
 * 6845 CRT Controller, in any of the five variants found in CPCs (see CrtcType).
 *
 * It only counts: characters along a line, raster lines within a character
 * row and rows within a frame. From those counters it derives the video
 * memory address (MA/RA), the display enable signal and the sync pulses.
 * clock() must be called once per microsecond (the CPC's 1 MHz character clock).
 *
 * Emulated differences between types:
 * - registers that can be read back, and the type 1 status register (&BExx);
 * - HSYNC width 0: no HSYNC on types 0 and 1, 16 characters on types 2, 3, 4;
 * - VSYNC height: R3 bits 7-4 on types 0, 3, 4, always 16 lines on types 1 and 2;
 * - R8 display skew (bits 5-4): only the HD6845S (type 0) is emulated with it;
 * - R6 = 0: type 1 shows the border at once, the others when the row counter
 *   next meets R6 (at the start of the next frame);
 * - display start (R12/R13): latched at the start of the frame, and on type 1
 *   also at the start of every line of the first character row.
 *
 * Not emulated, because their exact behaviour per type is not settled enough
 * to reproduce here: interlace (R8 bits 1-0), the display skew of types 3 and 4,
 * the precise moment each type compares R4, R5, R7 and R9 within a line (every
 * type compares them when a line ends, which is what the firmware and ordinary
 * raster code need), and the register read mirrors of types 3 and 4 for
 * registers below 12.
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
  /**
   * Vertical display flag. As on the real 6845 it is set when the frame starts
   * and cleared when the row counter becomes equal to R6: lowering R6 below the
   * current row does not bring the border before the frame ends, since the
   * counter never meets the new value.
   */
  private verticalDisplay = true;
  /** Display enable of the last two characters output, for the R8 skew (bit 0: the last one). */
  private enableHistory = 0;

  hsync = false;
  vsync = false;
  private hsyncElapsed = 0;
  private vsyncElapsed = 0;

  constructor(
    private readonly listener: CrtcListener,
    readonly type: CrtcType = DEFAULT_CRTC_TYPE,
  ) {
    this.regs.set(FIRMWARE_DEFAULTS);
    this.reset();
  }

  reset(): void {
    // A reset here is a power-on, whose address register content the 6845 data
    // sheet leaves undefined: start it at 0 so a reset machine always runs the same way.
    this.selected = 0;
    this.column = this.row = this.raster = 0;
    this.inVerticalAdjust = false;
    this.hsync = this.vsync = false;
    this.enableHistory = 0;
    this.rowAddress = this.displayStart;
    this.verticalDisplay = this.regs[Reg.VerticalDisplayed] !== 0;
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
    this.reset();
    this.selected = selected & 0x1f;
  }

  /**
   * Read from &BFxx. Every type reads back the cursor (R14-R15) and light pen
   * (R16-R17) addresses; the display start (R12-R13) is write-only on the
   * UM6845R and MC6845 (types 1 and 2), which is how software tells them from
   * type 0. Other registers read as zero.
   */
  readRegister(): number {
    const firstReadable: number = this.type === 1 || this.type === 2 ? Reg.CursorHigh : Reg.DisplayStartHigh;
    const readable = this.selected >= firstReadable && this.selected < REGISTER_COUNT;
    return readable ? this.regs[this.selected] : 0;
  }

  /**
   * Read from &BExx. Only the UM6845R (type 1) has a status register there:
   * bit 5 is set in the vertical border; bit 6 (light pen strobe) never is, as
   * a CPC has no light pen. Types 3 and 4 decode &BExx like &BFxx. Types 0 and
   * 2 do not drive the bus, which floats high.
   */
  readStatus(): number {
    if (this.type === 1) return this.verticallyDisplayed ? 0 : STATUS_VERTICAL_BLANKING;
    if (this.type === 3 || this.type === 4) return this.readRegister();
    return FLOATING_BUS;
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
    if (this.type !== 0) return this.rawDisplayEnabled;
    // The HD6845S can delay its display enable output by 1 or 2 characters,
    // or turn it off (skew 3): the picture moves right but MA does not.
    switch ((this.regs[Reg.InterlaceAndSkew] >> 4) & 3) {
      case 0:
        return this.rawDisplayEnabled;
      case 1:
        return (this.enableHistory & 1) !== 0;
      case 2:
        return (this.enableHistory & 2) !== 0;
      default:
        return false;
    }
  }

  /** Display enable before any skew. */
  private get rawDisplayEnabled(): boolean {
    return this.column < this.regs[Reg.HorizontalDisplayed] && this.verticallyDisplayed;
  }

  private get verticallyDisplayed(): boolean {
    // On the UM6845R, R6 = 0 brings the border at once, wherever the beam is.
    if (this.type === 1 && this.regs[Reg.VerticalDisplayed] === 0) return false;
    return this.verticalDisplay && !this.inVerticalAdjust;
  }

  /** Advances by one character clock (1 µs). */
  clock(): void {
    this.enableHistory = ((this.enableHistory << 1) | (this.rawDisplayEnabled ? 1 : 0)) & 3;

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

    if (this.column === this.regs[Reg.HorizontalSyncPosition] && !this.hsync && this.hsyncWidth > 0) {
      this.hsync = true;
      this.hsyncElapsed = 0;
      this.listener.hsyncStart();
    }
  }

  private get displayStart(): number {
    return ((this.regs[Reg.DisplayStartHigh] << 8) | this.regs[Reg.DisplayStartLow]) & MA_MASK;
  }

  /** HSYNC width in characters; 0 means no HSYNC at all. */
  private get hsyncWidth(): number {
    const width = this.regs[Reg.SyncWidths] & 0x0f;
    // Types 0 and 1 produce no HSYNC for a width of 0, the others one of 16 characters.
    return width === 0 && this.type >= 2 ? MAX_HSYNC_CHARS : width;
  }

  private get vsyncHeight(): number {
    // The UM6845R and MC6845 ignore the high nibble of R3: their VSYNC is always 16 lines.
    if (this.type === 1 || this.type === 2) return MAX_VSYNC_LINES;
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

    // The UM6845R reloads the display start at every line of the first row,
    // so R12/R13 written during that row already move the following lines.
    if (this.type === 1 && this.row === 0 && !this.inVerticalAdjust) this.rowAddress = this.displayStart;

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
      if (this.row === this.regs[Reg.VerticalDisplayed]) this.verticalDisplay = false;
    } else if (this.regs[Reg.VerticalTotalAdjust] > 0) {
      this.inVerticalAdjust = true;
      this.adjustLine = 0;
    } else {
      this.nextFrame();
    }
  }

  /** Start of a frame: types 0, 2, 3 and 4 only take the display start (R12/R13) here. */
  private nextFrame(): void {
    this.inVerticalAdjust = false;
    this.row = 0;
    this.raster = 0;
    this.rowAddress = this.displayStart;
    this.verticalDisplay = this.regs[Reg.VerticalDisplayed] !== 0;
  }
}
