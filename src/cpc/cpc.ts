import { Z80, type Z80Bus } from '../z80/z80';
import { Crtc, type CrtcListener } from './crtc';
import { KeyboardMatrix } from './keyboard';
import { HARDWARE_PALETTE } from './palette';

/** 4 MHz Z80, 1 MHz CRTC: one CRTC character every 4 T-states. */
export const CPU_CLOCK = 4_000_000;

/** Visible monitor area, in high-resolution (mode 2) pixels and scanlines. */
export const SCREEN_WIDTH = 768;
export const SCREEN_HEIGHT = 272;
const CHARS_VISIBLE = SCREEN_WIDTH / 16;
/** Monitor beam offsets relative to the CRTC sync signals. */
const HSYNC_TO_LEFT_EDGE = 14;
const VSYNC_TO_TOP_EDGE = 40;

/** 6128 RAM banking configurations: 16K bank number for each of the four 16K slots. */
const RAM_CONFIGS = [
  [0, 1, 2, 3], [0, 1, 2, 7], [4, 5, 6, 7], [0, 3, 2, 7],
  [0, 4, 2, 3], [0, 5, 2, 3], [0, 6, 2, 3], [0, 7, 2, 3],
];

export interface CpcRoms {
  /** 32K image: 16K OS firmware followed by 16K BASIC 1.1. */
  system: Uint8Array;
  /** Optional upper ROMs by slot (e.g. AMSDOS in slot 7). */
  upper?: Record<number, Uint8Array>;
}

export class Cpc implements Z80Bus, CrtcListener {
  readonly cpu: Z80;
  readonly crtc: Crtc;
  readonly keyboard = new KeyboardMatrix();

  /** 128K of RAM, as eight 16K banks. */
  readonly ram = new Uint8Array(128 * 1024);
  private readonly lowerRom: Uint8Array;
  private readonly upperRoms = new Map<number, Uint8Array>();
  private readonly basicRom: Uint8Array;

  // Memory mapping state
  private readonly readBank: Array<{ mem: Uint8Array; off: number }> = [];
  private readonly writeOff = [0, 0, 0, 0];
  private ramConfig = 0;
  private upperRomSlot = 0;

  // Gate Array
  private pen = 0;
  readonly inks = new Uint8Array(17);
  private mode = 1;
  private pendingMode = 1;
  private romConfig = 0;
  private intCounter = 0;
  private vsyncIntDelay = 0;

  // PPI 8255
  private ppiPortA = 0;
  private ppiPortC = 0;
  private ppiControl = 0x82;

  // AY-3-8912 PSG (registers only for now)
  readonly psgRegs = new Uint8Array(16);
  private psgSelected = 0;

  // Video output
  readonly frameBuffer = new Uint32Array(SCREEN_WIDTH * SCREEN_HEIGHT);
  private beamX = 0;
  private beamY = 0;
  private readonly palette32 = new Uint32Array(32);
  frameCount = 0;
  onFrame?: () => void;

  private cycleDebt = 0;

  constructor(roms: CpcRoms) {
    if (roms.system.length < 0x8000) throw new Error('CPC 6128 system ROM must be 32K (OS + BASIC)');
    this.lowerRom = roms.system.subarray(0, 0x4000);
    this.basicRom = roms.system.subarray(0x4000, 0x8000);
    for (const [slot, data] of Object.entries(roms.upper ?? {})) this.upperRoms.set(Number(slot), data);

    // Pack colours as little-endian ABGR for an ImageData-backed Uint32Array.
    HARDWARE_PALETTE.forEach(([r, g, b], i) => {
      this.palette32[i] = 0xff000000 | (b << 16) | (g << 8) | r;
    });

    this.cpu = new Z80(this);
    this.crtc = new Crtc(this);
    this.reset();
  }

  reset(): void {
    this.cpu.reset();
    this.crtc.reset();
    this.keyboard.releaseAll();
    this.ram.fill(0);
    this.ramConfig = 0;
    this.upperRomSlot = 0;
    this.romConfig = 0;
    this.mode = this.pendingMode = 1;
    this.intCounter = 0;
    this.vsyncIntDelay = 0;
    this.cpu.irq = false;
    this.inks.fill(0x14);
    this.ppiControl = 0x82;
    this.ppiPortA = this.ppiPortC = 0;
    this.psgRegs.fill(0);
    this.updateMemoryMap();
  }

  // ---- memory -------------------------------------------------------------
  private updateMemoryMap(): void {
    const cfg = RAM_CONFIGS[this.ramConfig & 7];
    for (let slot = 0; slot < 4; slot++) {
      this.writeOff[slot] = cfg[slot] * 0x4000;
      this.readBank[slot] = { mem: this.ram, off: cfg[slot] * 0x4000 };
    }
    if ((this.romConfig & 0x04) === 0) this.readBank[0] = { mem: this.lowerRom, off: 0 };
    if ((this.romConfig & 0x08) === 0) {
      const rom = this.upperRoms.get(this.upperRomSlot) ?? this.basicRom;
      this.readBank[3] = { mem: rom, off: 0 };
    }
  }

  read(addr: number): number {
    const b = this.readBank[addr >> 14];
    return b.mem[b.off + (addr & 0x3fff)];
  }

  write(addr: number, value: number): void {
    this.ram[this.writeOff[addr >> 14] + (addr & 0x3fff)] = value;
  }

  // ---- I/O ----------------------------------------------------------------
  ioRead(port: number): number {
    let value = 0xff;
    if ((port & 0x4000) === 0 && (port & 0x0300) === 0x0300) value &= this.crtc.readRegister();
    if ((port & 0x0800) === 0) value &= this.ppiRead((port >> 8) & 3);
    return value;
  }

  ioWrite(port: number, value: number): void {
    if ((port & 0xc000) === 0x4000) this.gateArrayWrite(value);
    if ((port & 0x8000) === 0 && (value & 0xc0) === 0xc0) {
      // 6128 RAM banking (decoded by the PAL on A15 = 0).
      this.ramConfig = value & 7;
      this.updateMemoryMap();
    }
    if ((port & 0x4000) === 0) {
      const fn = (port >> 8) & 3;
      if (fn === 0) this.crtc.selectRegister(value);
      else if (fn === 1) this.crtc.writeRegister(value);
    }
    if ((port & 0x2000) === 0) {
      this.upperRomSlot = value;
      this.updateMemoryMap();
    }
    if ((port & 0x0800) === 0) this.ppiWrite((port >> 8) & 3, value);
  }

  interruptAck(): void {
    this.cpu.irq = false;
    this.intCounter &= 0x1f;
  }

  private gateArrayWrite(value: number): void {
    switch (value >> 6) {
      case 0:
        this.pen = value & 0x10 ? 16 : value & 0x0f;
        break;
      case 1:
        this.inks[this.pen] = value & 0x1f;
        break;
      case 2:
        this.pendingMode = value & 3;
        this.romConfig = value & 0x0c;
        if (value & 0x10) {
          this.intCounter = 0;
          this.cpu.irq = false;
        }
        this.updateMemoryMap();
        break;
      default:
        // RAM banking is handled in ioWrite.
        break;
    }
  }

  // ---- PPI 8255 + PSG ---------------------------------------------------------
  private ppiRead(reg: number): number {
    switch (reg) {
      case 0:
        if (this.ppiControl & 0x10) return this.psgRead();
        return this.ppiPortA;
      case 1:
        // b7 tape in, b6 printer busy(0), b5 /EXP, b4 50Hz, b3-1 Amstrad, b0 VSYNC
        return 0x5e | (this.crtc.vsync ? 1 : 0);
      case 2:
        return this.ppiPortC;
      default:
        return 0xff;
    }
  }

  private ppiWrite(reg: number, value: number): void {
    switch (reg) {
      case 0:
        this.ppiPortA = value;
        this.psgUpdate();
        break;
      case 2:
        this.ppiPortC = value;
        this.psgUpdate();
        break;
      case 3:
        if (value & 0x80) {
          this.ppiControl = value;
          this.ppiPortA = 0;
          this.ppiPortC = 0;
        } else {
          const bit = (value >> 1) & 7;
          if (value & 1) this.ppiPortC |= 1 << bit; else this.ppiPortC &= ~(1 << bit);
          this.psgUpdate();
        }
        break;
    }
  }

  private psgUpdate(): void {
    const fn = this.ppiPortC >> 6;
    if (fn === 3) this.psgSelected = this.ppiPortA & 0x0f;
    else if (fn === 2) this.psgRegs[this.psgSelected] = this.ppiPortA;
  }

  private psgRead(): number {
    if ((this.ppiPortC >> 6) !== 1) return 0xff;
    if (this.psgSelected === 14) return this.keyboard.read(this.ppiPortC & 0x0f);
    return this.psgRegs[this.psgSelected];
  }

  // ---- CRTC events (Gate Array side) -----------------------------------------------
  hsyncStart(): void {
    this.mode = this.pendingMode;
    this.beamX = -HSYNC_TO_LEFT_EDGE;
    this.beamY++;
  }

  hsyncEnd(): void {
    this.intCounter++;
    if (this.vsyncIntDelay > 0 && --this.vsyncIntDelay === 0) {
      if (this.intCounter >= 32) this.cpu.irq = true;
      this.intCounter = 0;
    }
    if (this.intCounter >= 52) {
      this.intCounter = 0;
      this.cpu.irq = true;
    }
  }

  vsyncStart(): void {
    this.vsyncIntDelay = 2;
    this.beamY = -VSYNC_TO_TOP_EDGE;
    this.frameCount++;
    this.onFrame?.();
  }

  vsyncEnd(): void {}

  // ---- video ----------------------------------------------------------------------------
  /** Renders the current CRTC character (16 high-resolution pixels). */
  private renderChar(): void {
    const x = this.beamX++;
    const y = this.beamY;
    if (x < 0 || x >= CHARS_VISIBLE || y < 0 || y >= SCREEN_HEIGHT) return;
    const fb = this.frameBuffer;
    let o = y * SCREEN_WIDTH + x * 16;
    const crtc = this.crtc;

    if (!crtc.displayEnabled || crtc.hsync || crtc.vsync) {
      const col = crtc.hsync || crtc.vsync ? 0xff000000 : this.palette32[this.inks[16]];
      fb.fill(col, o, o + 16);
      return;
    }

    const ma = crtc.ma;
    const addr = ((ma & 0x3000) << 2) | ((crtc.ra & 7) << 11) | ((ma & 0x3ff) << 1);
    const pal = this.palette32;
    const inks = this.inks;
    for (let i = 0; i < 2; i++) {
      const v = this.ram[(addr + i) & 0xffff];
      switch (this.mode) {
        case 0: {
          const p0 = pal[inks[((v >> 7) & 1) | ((v >> 2) & 2) | ((v >> 3) & 4) | ((v << 2) & 8)]];
          const p1 = pal[inks[((v >> 6) & 1) | ((v >> 1) & 2) | ((v >> 2) & 4) | ((v << 3) & 8)]];
          fb[o] = fb[o + 1] = fb[o + 2] = fb[o + 3] = p0;
          fb[o + 4] = fb[o + 5] = fb[o + 6] = fb[o + 7] = p1;
          break;
        }
        case 1:
          for (let px = 0; px < 4; px++) {
            const c = pal[inks[((v >> (7 - px)) & 1) | (((v >> (3 - px)) & 1) << 1)]];
            fb[o + px * 2] = fb[o + px * 2 + 1] = c;
          }
          break;
        default:
          for (let px = 0; px < 8; px++) fb[o + px] = pal[inks[(v >> (7 - px)) & 1]];
      }
      o += 8;
    }
  }

  // ---- main loop -----------------------------------------------------------------------
  /**
   * Runs the machine for the given number of T-states.
   * Every instruction is stretched to a multiple of 4 T-states (CPC wait states).
   */
  run(cycles: number): void {
    let remaining = cycles - this.cycleDebt;
    while (remaining > 0) {
      const t = (this.cpu.step() + 3) & ~3;
      remaining -= t;
      for (let i = t >> 2; i > 0; i--) {
        this.renderChar();
        this.crtc.clock();
      }
    }
    this.cycleDebt = -remaining;
  }
}
