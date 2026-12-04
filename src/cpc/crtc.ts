/**
 * Motorola/Hitachi 6845 CRTC (CPC "type 0/1"-like behaviour).
 * Clocked once per microsecond (one character = two bytes of video RAM).
 */
export interface CrtcListener {
  hsyncStart(): void;
  hsyncEnd(): void;
  vsyncStart(): void;
  vsyncEnd(): void;
}

const REG_MASK = [0xff, 0xff, 0xff, 0xff, 0x7f, 0x1f, 0x7f, 0x7f, 0xff, 0x1f, 0x7f, 0x1f, 0x3f, 0xff, 0x3f, 0xff, 0x3f, 0xff];

export class Crtc {
  readonly regs = new Uint8Array(18);
  selected = 0;

  hcc = 0; // horizontal character counter
  vcc = 0; // vertical character (row) counter
  vlc = 0; // raster line within the row
  private maRow = 0;
  private inAdjust = false;
  private adjustCount = 0;

  hsync = false;
  vsync = false;
  private hsyncCount = 0;
  private vsyncCount = 0;

  constructor(private readonly listener: CrtcListener) {
    // Default values programmed by the CPC firmware.
    const init = [63, 40, 46, 0x8e, 38, 0, 25, 30, 0, 7, 0, 0, 0x30, 0, 0, 0];
    init.forEach((v, i) => (this.regs[i] = v));
    this.maRow = this.startAddress();
  }

  reset(): void {
    this.hcc = this.vcc = this.vlc = 0;
    this.inAdjust = false;
    this.hsync = this.vsync = false;
    this.maRow = this.startAddress();
  }

  selectRegister(v: number): void { this.selected = v & 0x1f; }

  writeRegister(v: number): void {
    if (this.selected < 16) this.regs[this.selected] = v & REG_MASK[this.selected];
  }

  readRegister(): number {
    // Only R12-R17 are readable (R14-R17 on type 0); others read as 0.
    if (this.selected >= 12 && this.selected < 18) return this.regs[this.selected];
    return 0;
  }

  private startAddress(): number {
    return ((this.regs[12] << 8) | this.regs[13]) & 0x3fff;
  }

  /** Memory address (MA) of the current character. */
  get ma(): number { return (this.maRow + this.hcc) & 0x3fff; }
  get ra(): number { return this.vlc; }
  get displayEnabled(): boolean {
    return this.hcc < this.regs[1] && this.vcc < this.regs[6] && !this.inAdjust;
  }

  /** Advances the CRTC by one character clock. */
  clock(): void {
    if (this.hsync && ++this.hsyncCount >= this.hsyncWidth()) {
      this.hsync = false;
      this.listener.hsyncEnd();
    }

    if (this.hcc === this.regs[0]) {
      this.hcc = 0;
      this.newLine();
    } else {
      this.hcc = (this.hcc + 1) & 0xff;
    }

    if (this.hcc === this.regs[2] && !this.hsync && this.hsyncWidth() > 0) {
      this.hsync = true;
      this.hsyncCount = 0;
      this.listener.hsyncStart();
    }
  }

  private hsyncWidth(): number { return this.regs[3] & 0x0f; }
  private vsyncHeight(): number { return (this.regs[3] >> 4) || 16; }

  private newLine(): void {
    if (this.vsync && ++this.vsyncCount >= this.vsyncHeight()) {
      this.vsync = false;
      this.listener.vsyncEnd();
    }

    if (this.inAdjust) {
      if (++this.adjustCount >= this.regs[5]) this.newFrame();
      else this.vlc = (this.vlc + 1) & 0x1f;
    } else if (this.vlc === this.regs[9]) {
      this.vlc = 0;
      this.maRow = (this.maRow + this.regs[1]) & 0x3fff;
      if (this.vcc === this.regs[4]) {
        if (this.regs[5] > 0) {
          this.inAdjust = true;
          this.adjustCount = 0;
        } else {
          this.newFrame();
        }
      } else {
        this.vcc = (this.vcc + 1) & 0x7f;
      }
    } else {
      this.vlc = (this.vlc + 1) & 0x1f;
    }

    if (!this.vsync && !this.inAdjust && this.vlc === 0 && this.vcc === this.regs[7]) {
      this.vsync = true;
      this.vsyncCount = 0;
      this.listener.vsyncStart();
    }
  }

  private newFrame(): void {
    this.inAdjust = false;
    this.vcc = 0;
    this.vlc = 0;
    this.maRow = this.startAddress();
  }
}
