import { PSG_BUS, type Psg } from './psg';

/** Control word bit 7 selects "mode set" (1) or "port C bit set/reset" (0). */
const CONTROL_MODE_SET = 0x80;
const CONTROL_PORT_A_INPUT = 0x10;
/** Power-on control word: port A output, port B input, port C output. */
const DEFAULT_CONTROL = 0x82;

/**
 * Port B inputs: bit 6 printer ready, bit 5 /EXP, bit 4 50 Hz refresh,
 * bits 3-1 manufacturer (Amstrad). Bit 0 carries the CRTC VSYNC.
 */
const PORT_B_STATIC = 0x5e;
/** Port B bit 7: data from the cassette deck. */
const PORT_B_CASSETTE = 0x80;
/** Port C bit 4 switches the cassette motor. */
const PORT_C_MOTOR = 0x10;

/** The cassette deck as seen from the PPI. */
export interface CassettePort {
  readonly level: boolean;
  motorOn: boolean;
}

/**
 * Intel 8255 Peripheral Interface. On the CPC, port A is the PSG data bus,
 * port B reads status lines and port C drives the PSG bus control and the
 * keyboard line selection.
 */
export class Ppi {
  private portA = 0;
  private portC = 0;
  private controlWord = DEFAULT_CONTROL;

  constructor(
    private readonly psg: Psg,
    private readonly vsync: () => boolean,
    private readonly cassette?: CassettePort,
  ) {}

  /** PSG bus control function, from BDIR and BC1 on port C bits 7-6. */
  private get busControl(): number {
    return this.portC >> 6;
  }

  reset(): void {
    this.portA = 0;
    this.portC = 0;
    this.controlWord = DEFAULT_CONTROL;
    if (this.cassette) this.cassette.motorOn = false;
  }

  /** Output latches and control word, for snapshots. */
  get state(): { portA: number; portC: number; control: number } {
    return { portA: this.portA, portC: this.portC, control: this.controlWord };
  }

  /** Restores the latches without driving the PSG bus (its state is restored separately). */
  restore(state: { portA: number; portC: number; control: number }): void {
    this.portA = state.portA;
    this.portC = state.portC;
    this.controlWord = state.control;
    this.psg.keyboardLine = this.portC & 0x0f;
    if (this.cassette) this.cassette.motorOn = (this.portC & PORT_C_MOTOR) !== 0;
  }

  /** Reads register 0-3 (ports A, B, C and the write-only control word). */
  read(register: number): number {
    switch (register & 3) {
      case 0:
        if ((this.controlWord & CONTROL_PORT_A_INPUT) === 0) return this.portA;
        return this.busControl === PSG_BUS.read ? this.psg.read() : 0xff;
      case 1:
        return PORT_B_STATIC | (this.vsync() ? 1 : 0) | (this.cassette?.level ? PORT_B_CASSETTE : 0);
      case 2:
        return this.portC;
      default:
        return 0xff;
    }
  }

  write(register: number, value: number): void {
    switch (register & 3) {
      case 0:
        this.portA = value;
        break;
      case 1:
        return; // port B is an input
      case 2:
        this.portC = value;
        break;
      default:
        if (value & CONTROL_MODE_SET) {
          // Changing mode clears every output latch.
          this.controlWord = value;
          this.portA = 0;
          this.portC = 0;
        } else {
          const mask = 1 << ((value >> 1) & 7);
          if (value & 1) this.portC |= mask;
          else this.portC &= ~mask;
        }
    }
    this.psg.keyboardLine = this.portC & 0x0f;
    if (this.cassette) this.cassette.motorOn = (this.portC & PORT_C_MOTOR) !== 0;
    this.psg.control(this.busControl, this.portA);
  }
}
