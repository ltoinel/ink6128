import type { KeyboardMatrix } from './keyboard';

/** Bus control functions, from the BDIR and BC1 lines (PPI port C bits 7-6). */
export const PSG_BUS = { inactive: 0, read: 1, write: 2, latchAddress: 3 } as const;

const REG_TONE_A = 0;
const REG_NOISE_PERIOD = 6;
const REG_MIXER = 7;
const REG_AMPLITUDE_A = 8;
const REG_ENVELOPE_PERIOD = 11;
const REG_ENVELOPE_SHAPE = 13;
/** Register 14 is I/O port A, wired to the keyboard matrix columns. */
const REG_KEYBOARD = 14;
/** Register 7 bit 6: I/O port A is an output (0: an input). */
const MIXER_PORT_A_OUTPUT = 0x40;
/** The low 4 bits of a latched address pick one of the 16 registers. */
const REGISTER_BITS = 0x0f;
/**
 * The high 4 address bits are the chip select, mask-programmed to 0000 on the
 * AY-3-8912: latching an address with any of them set deselects the chip, and
 * it ignores reads and writes until a matching address is latched
 * (General Instrument AY-3-8910/8912 data manual, register array addressing).
 */
const CHIP_SELECT_BITS = 0xf0;
/** A deselected chip leaves its data bus floating: the PPI reads all ones. */
const FLOATING_BUS = 0xff;
/** Number of significant bits of each register. */
const REGISTER_MASKS = [
  0xff, 0x0f, 0xff, 0x0f, 0xff, 0x0f, 0x1f, 0xff, 0x1f, 0x1f, 0x1f, 0xff, 0xff, 0x0f, 0xff, 0xff,
];

/** The PSG is clocked at 1 MHz on the CPC, so one clock is one microsecond. */
const CLOCK_HZ = 1_000_000;
/** Tone counters advance every 8 µs; each half-wave lasts "period" steps. */
const TONE_STEP_US = 8;
/** Noise and envelope generators advance at half that rate. */
const SLOW_STEPS = 2;

/** Envelope shape bits (register 13). */
const ENV_CONTINUE = 0x08;
const ENV_ATTACK = 0x04;
const ENV_ALTERNATE = 0x02;
const ENV_HOLD = 0x01;
const ENV_MAX = 15;
const AMPLITUDE_USES_ENVELOPE = 0x10;

/** Measured output level of the 16 amplitude steps (logarithmic, ~3 dB per step). */
const LEVELS = [
  0, 0.0137, 0.0205, 0.0291, 0.0423, 0.0618, 0.0847, 0.1369, 0.1691, 0.2647, 0.3527, 0.4499, 0.5704, 0.6873,
  0.8482, 1,
];
/**
 * CPC stereo wiring: channel A on the left, C on the right, B on both.
 * Scaled so that three channels at full volume do not clip.
 */
const PAN_LEFT = [0.5, 0.25, 0];
const PAN_RIGHT = [0, 0.25, 0.5];

/** Interleaved stereo samples kept between two calls to takeSamples() (about 0.7 s at 48 kHz). */
const SAMPLE_BUFFER_FRAMES = 32_768;

/**
 * General Instrument AY-3-8912 Programmable Sound Generator: three square
 * wave channels, a noise generator and an envelope generator, plus the I/O
 * port the CPC uses to read the keyboard.
 */
export class Psg {
  readonly regs = new Uint8Array(16);
  /** The latched address: register number in the low 4 bits, chip select in the high 4. */
  private address = 0;
  /** Keyboard line being scanned (PPI port C bits 3-0). */
  keyboardLine = 0;

  private readonly toneCounter = [0, 0, 0];
  private readonly toneOutput = [0, 0, 0];
  private noiseCounter = 0;
  /** 17-bit linear feedback shift register. */
  private noiseShift = 1;
  private noiseOutput = 0;
  private envelopeCounter = 0;
  private envelopeLevel = 0;
  private envelopeDirection = 1;
  private envelopeHolding = false;
  private slowStep = 0;
  /** Microseconds not yet turned into a generator step. */
  private pendingUs = 0;

  /** Output sample rate; 0 disables sample generation (headless use). */
  private sampleRate = 0;
  private usPerSample = 0;
  private sampleClock = 0;
  private sumLeft = 0;
  private sumRight = 0;
  private sumCount = 0;
  private readonly samples = new Float32Array(SAMPLE_BUFFER_FRAMES * 2);
  private sampleCount = 0;

  constructor(private readonly keyboard: KeyboardMatrix) {
    this.reset();
  }

  reset(): void {
    // Like the real chip: every register cleared, so all amplitudes are zero.
    this.regs.fill(0);
    this.address = 0;
    this.keyboardLine = 0;
    this.toneCounter.fill(0);
    this.toneOutput.fill(0);
    this.noiseCounter = 0;
    this.noiseShift = 1;
    this.envelopeCounter = 0;
    this.envelopeLevel = 0;
    this.envelopeDirection = 1;
    this.envelopeHolding = true;
    this.noiseOutput = 0;
    this.slowStep = 0;
    this.pendingUs = 0;
    this.sampleClock = 0;
    this.sumLeft = this.sumRight = 0;
    this.sumCount = 0;
    this.sampleCount = 0;
  }

  /** Starts producing samples at the given rate (e.g. the AudioContext's). */
  enableOutput(sampleRate: number): void {
    this.sampleRate = sampleRate;
    this.usPerSample = CLOCK_HZ / sampleRate;
    this.sampleClock = 0;
    this.sampleCount = 0;
  }

  /** Applies a bus control function with the given value on the data bus. */
  control(bus: number, data: number): void {
    if (bus === PSG_BUS.latchAddress) this.address = data;
    else if (bus === PSG_BUS.write && this.chipSelected) this.writeRegister(this.selected, data);
  }

  writeRegister(register: number, value: number): void {
    this.regs[register] = value & REGISTER_MASKS[register];
    if (register === REG_ENVELOPE_SHAPE) this.restartEnvelope();
  }

  /** The latched address (a value above 15 has deselected the chip). */
  get selectedRegister(): number {
    return this.address;
  }

  private get selected(): number {
    return this.address & REGISTER_BITS;
  }

  private get chipSelected(): boolean {
    return (this.address & CHIP_SELECT_BITS) === 0;
  }

  /** Loads all registers (from a snapshot). */
  restore(regs: ArrayLike<number>, selected: number): void {
    for (let r = 0; r < this.regs.length; r++) this.writeRegister(r, regs[r]);
    this.address = selected & 0xff;
  }

  /** Value the PSG drives on the data bus during a read. */
  read(): number {
    if (!this.chipSelected) return FLOATING_BUS;
    if (this.selected === REG_KEYBOARD) {
      const input = this.keyboard.read(this.keyboardLine);
      // A port set as an output reads back the last value written ANDed with
      // what drives its pins (AY-3-8912 data manual, I/O port operation).
      return this.regs[REG_MIXER] & MIXER_PORT_A_OUTPUT ? this.regs[REG_KEYBOARD] & input : input;
    }
    return this.regs[this.selected];
  }

  /** Advances the generators by a number of microseconds. */
  advance(us: number): void {
    this.pendingUs += us;
    while (this.pendingUs >= TONE_STEP_US) {
      this.pendingUs -= TONE_STEP_US;
      this.step();
    }
  }

  /** Returns the interleaved stereo samples produced since the last call. */
  takeSamples(): Float32Array {
    const out = this.samples.slice(0, this.sampleCount);
    this.sampleCount = 0;
    return out;
  }

  /** Current output level of each channel (0-1), for tests and visualisation. */
  channelLevels(): number[] {
    return [0, 1, 2].map((channel) => this.channelLevel(channel));
  }

  private step(): void {
    for (let channel = 0; channel < 3; channel++) {
      if (++this.toneCounter[channel] >= this.tonePeriod(channel)) {
        this.toneCounter[channel] = 0;
        this.toneOutput[channel] ^= 1;
      }
    }
    if (++this.slowStep >= SLOW_STEPS) {
      this.slowStep = 0;
      this.stepNoise();
      this.stepEnvelope();
    }
    if (this.sampleRate > 0) this.mix();
  }

  private tonePeriod(channel: number): number {
    const period = this.regs[REG_TONE_A + channel * 2] | (this.regs[REG_TONE_A + channel * 2 + 1] << 8);
    return period || 1;
  }

  private stepNoise(): void {
    if (++this.noiseCounter < (this.regs[REG_NOISE_PERIOD] || 1)) return;
    this.noiseCounter = 0;
    const feedback = (this.noiseShift ^ (this.noiseShift >> 3)) & 1;
    this.noiseShift = (this.noiseShift >> 1) | (feedback << 16);
    this.noiseOutput = this.noiseShift & 1;
  }

  private restartEnvelope(): void {
    const attack = (this.regs[REG_ENVELOPE_SHAPE] & ENV_ATTACK) !== 0;
    this.envelopeLevel = attack ? 0 : ENV_MAX;
    this.envelopeDirection = attack ? 1 : -1;
    this.envelopeHolding = false;
    this.envelopeCounter = 0;
  }

  /** One of the 16 steps of an envelope cycle; its length is the period register. */
  private stepEnvelope(): void {
    if (this.envelopeHolding) return;
    const period = this.regs[REG_ENVELOPE_PERIOD] | (this.regs[REG_ENVELOPE_PERIOD + 1] << 8);
    if (++this.envelopeCounter < (period || 1)) return;
    this.envelopeCounter = 0;
    const next = this.envelopeLevel + this.envelopeDirection;
    if (next >= 0 && next <= ENV_MAX) {
      this.envelopeLevel = next;
      return;
    }
    this.endEnvelopeCycle();
  }

  /** Decides what follows a complete ramp, from the shape bits. */
  private endEnvelopeCycle(): void {
    const shape = this.regs[REG_ENVELOPE_SHAPE];
    if ((shape & ENV_CONTINUE) === 0) {
      // Shapes 0-7: a single ramp, then silence.
      this.envelopeLevel = 0;
      this.envelopeHolding = true;
    } else if (shape & ENV_HOLD) {
      // Hold the last level, or its opposite when alternating.
      const last = this.envelopeDirection > 0 ? ENV_MAX : 0;
      this.envelopeLevel = shape & ENV_ALTERNATE ? ENV_MAX - last : last;
      this.envelopeHolding = true;
    } else if (shape & ENV_ALTERNATE) {
      // Triangle: reverse direction.
      this.envelopeDirection = -this.envelopeDirection;
      this.envelopeLevel = this.envelopeDirection > 0 ? 0 : ENV_MAX;
    } else {
      // Sawtooth: restart the ramp.
      this.envelopeLevel = this.envelopeDirection > 0 ? 0 : ENV_MAX;
    }
  }

  private channelLevel(channel: number): number {
    const mixer = this.regs[REG_MIXER];
    const toneOn = (mixer & (1 << channel)) === 0;
    const noiseOn = (mixer & (8 << channel)) === 0;
    const high = (!toneOn || this.toneOutput[channel] === 1) && (!noiseOn || this.noiseOutput === 1);
    if (!high) return 0;
    const amplitude = this.regs[REG_AMPLITUDE_A + channel];
    return LEVELS[amplitude & AMPLITUDE_USES_ENVELOPE ? this.envelopeLevel : amplitude & 0x0f];
  }

  /** Accumulates the current output and emits averaged samples at the output rate. */
  private mix(): void {
    for (let channel = 0; channel < 3; channel++) {
      const level = this.channelLevel(channel);
      this.sumLeft += level * PAN_LEFT[channel];
      this.sumRight += level * PAN_RIGHT[channel];
    }
    this.sumCount++;
    this.sampleClock += TONE_STEP_US;
    if (this.sampleClock < this.usPerSample) return;
    this.sampleClock -= this.usPerSample;
    if (this.sampleCount + 2 <= this.samples.length) {
      this.samples[this.sampleCount++] = this.sumLeft / this.sumCount;
      this.samples[this.sampleCount++] = this.sumRight / this.sumCount;
    }
    this.sumLeft = this.sumRight = 0;
    this.sumCount = 0;
  }
}
