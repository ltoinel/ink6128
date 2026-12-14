import { Fdc } from '../disk/fdc';
import type { DiskImage } from '../disk/dsk';
import { TapeDeck } from '../tape/tape';
import { Z80, type Z80Bus } from '../z80/z80';
import { T_STATES_PER_US } from './clock';
import { Crtc, type CrtcListener, type CrtcType } from './crtc';
import { GateArray } from './gate-array';
import { KeyboardMatrix } from './keyboard';
import { Memory, type CpcRoms } from './memory';
import { Ppi } from './ppi';
import { Psg } from './psg';
import { Video } from './video';
import { BusTimer } from './wait-states';

export type { CpcRoms } from './memory';
export { CRTC_TYPES, DEFAULT_CRTC_TYPE, parseCrtcType, type CrtcType } from './crtc';
export { SCREEN_HEIGHT, SCREEN_WIDTH } from './video';

export { BOOT_SECONDS, CPU_CLOCK, T_STATES_PER_US } from './clock';
/** AMSDOS sits in expansion ROM slot 7, as in a real 6128. */
export const AMSDOS_SLOT = 7;

/**
 * I/O address decoding. The CPC decodes ports partially: a device is selected
 * when "its" address line is low, whatever the other lines are.
 */
const A15 = 0x8000;
const A14 = 0x4000;
const A13 = 0x2000;
const A11 = 0x0800;
const A10 = 0x0400;
const A8 = 0x0100;
const A7 = 0x0080;
const A0 = 0x0001;
/** The disk interface is selected by A10 and A7 both low. */
const isFdcPort = (port: number): boolean => (port & (A10 | A7)) === 0;
/** Function selected within a device by address lines A9-A8. */
const portFunction = (port: number): number => (port >> 8) & 3;

const CRTC_SELECT = 0;
const CRTC_WRITE = 1;
/** &BExx: the status register of a type 1 CRTC. */
const CRTC_STATUS = 2;
const CRTC_READ = 3;
/** Gate Array function 3 (bits 7-6 set) is the RAM banking register. */
const RAM_BANKING = 0xc0;
/** Unselected devices leave the data bus floating high. */
const FLOATING_BUS = 0xff;

/** Hardware variants of the machine. */
export interface CpcOptions {
  /** Which CRTC chip is fitted (0 to 4); DEFAULT_CRTC_TYPE when omitted. */
  crtcType?: CrtcType | undefined;
}

/**
 * An Amstrad CPC 6128: wires the CPU to the memory and peripherals and runs
 * them in lockstep. It has no dependency on the browser.
 */
export class Cpc implements Z80Bus, CrtcListener {
  readonly cpu: Z80;
  readonly memory: Memory;
  readonly crtc: Crtc;
  readonly gateArray: GateArray;
  readonly keyboard = new KeyboardMatrix();
  readonly psg: Psg;
  readonly ppi: Ppi;
  readonly video: Video;
  readonly fdc = new Fdc();
  readonly tape = new TapeDeck();

  /** Number of frames displayed since power-on. */
  frameCount = 0;
  /** Called at the start of each vertical sync (50 Hz). */
  onFrame?: () => void;

  /** T-states executed beyond the budget of the previous run() call. */
  private overrun = 0;
  /** Addresses where run() stops before executing the instruction. */
  readonly breakpoints = new Set<number>();
  /** Set when run() stopped on a breakpoint; cleared by the next run(). */
  breakpointHit: number | undefined;
  /** The breakpoint run() stopped on, passed over when execution resumes. */
  private resumeFrom: number | undefined;
  /** Bus accesses of the current instruction, to apply the Gate Array's wait states. */
  private readonly busTimer = new BusTimer();
  /** Characters already drawn during the current instruction (before an I/O write). */
  private charsDone = 0;
  /** Refresh register when the current instruction started. */
  private rAtStart = 0;

  constructor(roms: CpcRoms, options: CpcOptions = {}) {
    this.memory = new Memory(roms);
    this.cpu = new Z80(this);
    this.crtc = new Crtc(this, options.crtcType);
    this.gateArray = new GateArray({
      setInterrupt: (asserted) => {
        this.cpu.irq = asserted;
      },
      setRomEnabled: (lower, upper) => {
        this.memory.setRomEnabled(lower, upper);
      },
    });
    this.psg = new Psg(this.keyboard);
    this.ppi = new Ppi(this.psg, () => this.crtc.vsync, this.tape);
    // The video hardware only ever sees the base 64K, whatever the banking.
    this.video = new Video(this.crtc, this.gateArray, this.memory.ram);
  }

  /** Hard reset, equivalent to switching the machine off and on. */
  reset(): void {
    this.memory.reset();
    this.cpu.reset();
    this.crtc.reset();
    this.gateArray.reset();
    this.psg.reset();
    this.ppi.reset();
    this.video.reset();
    this.fdc.reset();
    this.keyboard.releaseAll();
    this.overrun = 0;
    this.resumeFrom = undefined;
  }

  /**
   * Runs the machine for (at least) the given number of T-states, or until
   * the CPU reaches a breakpoint (then breakpointHit is set and the rest of
   * the time is dropped). Calling run() again resumes past that breakpoint.
   */
  run(tStates: number): void {
    let remaining = tStates - this.overrun;
    this.breakpointHit = undefined;
    while (remaining > 0) {
      if (this.breakpoints.size > 0 && this.stopsAt(this.cpu.pc)) {
        this.breakpointHit = this.resumeFrom = this.cpu.pc;
        this.overrun = 0;
        return;
      }
      remaining -= this.stepInstruction() * T_STATES_PER_US;
    }
    this.overrun = -remaining;
  }

  private stopsAt(pc: number): boolean {
    if (pc === this.resumeFrom) return false;
    return this.breakpoints.has(pc) && !this.cpu.halted;
  }

  /** Executes one instruction with all the chips clocked; returns its length in microseconds. */
  stepInstruction(): number {
    this.resumeFrom = undefined;
    const chars = this.step();
    this.clockVideo(chars);
    this.psg.advance(chars);
    this.fdc.advance(chars);
    this.tape.advance(chars);
    return chars;
  }

  /** Executes one instruction; returns its length in microseconds (CRTC characters). */
  private step(): number {
    this.rAtStart = this.cpu.r;
    this.busTimer.reset();
    this.charsDone = 0;
    const tStates = this.cpu.step();
    // An interrupt acknowledge is not timed access by access: its length is rounded up to a microsecond.
    if (this.busTimer.interrupt) return Math.ceil(tStates / T_STATES_PER_US);
    return this.busTimer.instructionUs(this.opcodeFetchesSoFar(), tStates);
  }

  /** Draws the characters of the instruction that were not drawn yet. */
  private clockVideo(chars: number): void {
    for (let i = this.charsDone; i < chars; i++) {
      this.video.renderChar();
      this.crtc.clock();
    }
    this.charsDone = Math.max(this.charsDone, chars);
  }

  /**
   * Before an I/O access takes effect, the screen catches up to the moment it
   * happens within the instruction: palette and CRTC changes land on the
   * right character, which raster effects rely on, and a read sees the VSYNC
   * and CRTC status of that character.
   */
  private catchUpVideo(): void {
    if (this.busTimer.interrupt) return;
    this.clockVideo(this.busTimer.latestAccessUs(this.opcodeFetchesSoFar()));
  }

  /** Opcode fetches of the instruction so far: the refresh register counts them. */
  private opcodeFetchesSoFar(): number {
    return (this.cpu.r - this.rAtStart) & 0x7f;
  }

  /** Inserts a disk into drive A (or B), or ejects it when undefined. */
  insertDisk(disk: DiskImage | undefined, drive = 0): void {
    this.fdc.insert(disk, drive);
  }

  // ---- Z80 bus --------------------------------------------------------------
  read(addr: number): number {
    const value = this.memory.read(addr);
    this.busTimer.record('mem', false, value);
    return value;
  }

  write(addr: number, value: number): void {
    this.busTimer.record('mem', true, value);
    this.memory.write(addr, value);
  }

  ioRead(port: number): number {
    this.busTimer.record('io', false, 0);
    // The VSYNC on PPI port B and the CRTC status are read at the moment of the access.
    this.catchUpVideo();
    let value = FLOATING_BUS;
    if ((port & A14) === 0) value &= this.crtcRead(portFunction(port));
    if ((port & A11) === 0) value &= this.ppi.read(portFunction(port));
    if (isFdcPort(port) && (port & A8) !== 0) {
      value &= (port & A0) !== 0 ? this.fdc.readData() : this.fdc.readStatus();
    }
    return value;
  }

  ioWrite(port: number, value: number): void {
    this.busTimer.record('io', true, value);
    this.catchUpVideo();
    if ((port & A15) === 0 && (port & A14) !== 0) this.gateArray.write(value);
    if ((port & A15) === 0 && (value & RAM_BANKING) === RAM_BANKING) this.memory.selectRamConfig(value);
    if ((port & A14) === 0) this.crtcWrite(portFunction(port), value);
    if ((port & A13) === 0) this.memory.selectUpperRom(value);
    if ((port & A11) === 0) this.ppi.write(portFunction(port), value);
    if (isFdcPort(port)) this.fdcWrite(port, value);
  }

  /** &FA7E switches the drive motors; &FB7F is the FDC data register. */
  private fdcWrite(port: number, value: number): void {
    if ((port & A8) === 0) this.fdc.motorOn = (value & 1) !== 0;
    else if ((port & A0) !== 0) this.fdc.writeData(value);
  }

  interruptAck(): void {
    this.busTimer.interrupt = true;
    this.gateArray.acknowledgeInterrupt();
  }

  /** &BFxx reads a register, &BExx the status (type 1 only); &BCxx and &BDxx are write-only. */
  private crtcRead(fn: number): number {
    if (fn === CRTC_READ) return this.crtc.readRegister();
    if (fn === CRTC_STATUS) return this.crtc.readStatus();
    return FLOATING_BUS;
  }

  private crtcWrite(fn: number, value: number): void {
    if (fn === CRTC_SELECT) this.crtc.selectRegister(value);
    else if (fn === CRTC_WRITE) this.crtc.writeRegister(value);
  }

  // ---- CRTC sync signals, fanned out to the Gate Array and the monitor --------
  hsyncStart(): void {
    this.gateArray.hsyncStart();
    this.video.hsyncStart();
  }

  hsyncEnd(): void {
    this.gateArray.hsyncEnd();
  }

  vsyncStart(): void {
    this.gateArray.vsyncStart();
    this.video.vsyncStart();
    this.frameCount++;
    this.onFrame?.();
  }

  vsyncEnd(): void {
    // Nothing on the CPC reacts to the end of VSYNC.
  }
}

/** A CPC 6128 as sold: the system ROM (OS and BASIC 1.1) and AMSDOS in its slot. */
export function cpc6128(system: Uint8Array, amsdos: Uint8Array, options: CpcOptions = {}): Cpc {
  return new Cpc({ system, upper: { [AMSDOS_SLOT]: amsdos } }, options);
}
