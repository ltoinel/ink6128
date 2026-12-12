/**
 * Reader for TZX tape images; .CDT files are TZX files holding CPC software.
 * A tape becomes a list of signal segments: how long the signal stays at a
 * level, in CPC T-states (4 MHz).
 */

const SIGNATURE = 'ZXTape!';
const HEADER_SIZE = 10;
/** TZX timings are given in ZX Spectrum T-states (3.5 MHz). */
const TZX_CLOCK = 3_500_000;
const CPC_CLOCK = 4_000_000;
const T_PER_MS = CPC_CLOCK / 1000;

/** Standard Spectrum ROM timings, used by block 0x10. */
const ROM = { pilot: 2168, sync1: 667, sync2: 735, zero: 855, one: 1710, headerPilot: 8063, dataPilot: 3223 };

export interface TapeImage {
  /** Duration of each segment, in CPC T-states. */
  readonly durations: Int32Array;
  /** Signal level (0/1) during each segment. */
  readonly levels: Uint8Array;
  /** Segment index at which each data block starts, to show progress. */
  readonly blockStarts: readonly number[];
}

/**
 * The most signal segments a tape may hold. A block a few bytes long can ask
 * for 65535 pulses (a pure tone, a pilot), so a crafted file of a few MB could
 * otherwise ask for billions. Sixteen million is over an hour of signal at the
 * CPC's 2000 baud: two pulses a bit, about 1 MB of data, far more than any tape.
 */
export const MAX_TAPE_SEGMENTS = 16_000_000;
/** The first size of the segment arrays, doubled as they fill. */
const INITIAL_SEGMENTS = 1 << 16;

/** Collects segments; a pulse holds the current level, then the signal flips. */
class SignalBuilder {
  private durations = new Int32Array(INITIAL_SEGMENTS);
  private levels = new Uint8Array(INITIAL_SEGMENTS);
  private length = 0;
  readonly blockStarts: number[] = [];
  level = 0;

  pulse(tzxStates: number): void {
    this.hold(Math.round((tzxStates * CPC_CLOCK) / TZX_CLOCK), this.level);
    this.level ^= 1;
  }

  hold(cpcStates: number, level: number): void {
    if (cpcStates <= 0) return;
    if (this.length === this.durations.length) this.grow();
    this.durations[this.length] = cpcStates;
    this.levels[this.length++] = level;
  }

  /** Doubles the arrays, up to the limit: a longer tape is refused. */
  private grow(): void {
    if (this.length >= MAX_TAPE_SEGMENTS) {
      throw new Error(`Tape too long: more than ${MAX_TAPE_SEGMENTS.toLocaleString('en')} pulses`);
    }
    const size = Math.min(this.length * 2, MAX_TAPE_SEGMENTS);
    const durations = new Int32Array(size);
    durations.set(this.durations);
    const levels = new Uint8Array(size);
    levels.set(this.levels);
    this.durations = durations;
    this.levels = levels;
  }

  /** Data bits: each bit is two pulses of the zero or one length, most significant bit first. */
  data(bytes: Uint8Array, zero: number, one: number, lastBits: number): void {
    bytes.forEach((byte, i) => {
      const bits = i === bytes.length - 1 ? lastBits : 8;
      for (let bit = 0; bit < bits; bit++) {
        const length = byte & (0x80 >> bit) ? one : zero;
        this.pulse(length);
        this.pulse(length);
      }
    });
  }

  /** A pause: the signal ends its last edge, then stays low. */
  pause(ms: number): void {
    if (ms <= 0) return;
    this.hold(ms * T_PER_MS, this.level);
    this.level = 0;
  }

  markBlock(): void {
    this.blockStarts.push(this.length);
  }

  build(): TapeImage {
    return {
      durations: this.durations.slice(0, this.length),
      levels: this.levels.slice(0, this.length),
      blockStarts: this.blockStarts,
    };
  }
}

class Reader {
  constructor(
    readonly bytes: Uint8Array,
    public offset: number,
  ) {}
  byte(): number {
    return this.bytes[this.offset++];
  }
  word(): number {
    return this.byte() | (this.byte() << 8);
  }
  triple(): number {
    return this.word() | (this.byte() << 16);
  }
  dword(): number {
    return this.word() + this.word() * 0x10000;
  }
  take(length: number): Uint8Array {
    const out = this.bytes.subarray(this.offset, this.offset + length);
    this.offset += length;
    return out;
  }
}

type BlockReader = (r: Reader, out: SignalBuilder) => void;

function turboData(
  out: SignalBuilder,
  timing: { pilot: number; sync1: number; sync2: number; zero: number; one: number; pilotCount: number },
  lastBits: number,
  pause: number,
  data: Uint8Array,
): void {
  out.markBlock();
  for (let i = 0; i < timing.pilotCount; i++) out.pulse(timing.pilot);
  out.pulse(timing.sync1);
  out.pulse(timing.sync2);
  out.data(data, timing.zero, timing.one, lastBits);
  out.pause(pause);
}

const BLOCKS: Partial<Record<number, BlockReader>> = {
  // Standard speed data (Spectrum ROM loader timings).
  0x10: (r, out) => {
    const pause = r.word();
    const data = r.take(r.word());
    const pilotCount = data[0] < 0x80 ? ROM.headerPilot : ROM.dataPilot;
    turboData(out, { ...ROM, pilotCount }, 8, pause, data);
  },
  // Turbo speed data: the block CPC tapes use.
  0x11: (r, out) => {
    const timing = {
      pilot: r.word(),
      sync1: r.word(),
      sync2: r.word(),
      zero: r.word(),
      one: r.word(),
      pilotCount: r.word(),
    };
    const lastBits = r.byte();
    const pause = r.word();
    turboData(out, timing, lastBits, pause, r.take(r.triple()));
  },
  // Pure tone.
  0x12: (r, out) => {
    const length = r.word();
    const count = r.word();
    for (let i = 0; i < count; i++) out.pulse(length);
  },
  // Pulse sequence.
  0x13: (r, out) => {
    const count = r.byte();
    for (let i = 0; i < count; i++) out.pulse(r.word());
  },
  // Pure data.
  0x14: (r, out) => {
    const zero = r.word();
    const one = r.word();
    const lastBits = r.byte();
    const pause = r.word();
    out.markBlock();
    out.data(r.take(r.triple()), zero, one, lastBits);
    out.pause(pause);
  },
  // Direct recording: one bit per sample is the signal level.
  0x15: (r, out) => {
    const sampleStates = r.word();
    const pause = r.word();
    const lastBits = r.byte();
    const samples = r.take(r.triple());
    const sampleLength = (sampleStates * CPC_CLOCK) / TZX_CLOCK;
    samples.forEach((byte, i) => {
      const bits = i === samples.length - 1 ? lastBits : 8;
      for (let bit = 0; bit < bits; bit++) out.hold(Math.round(sampleLength), (byte >> (7 - bit)) & 1);
    });
    out.pause(pause);
  },
  // Pause, or "stop the tape" when 0: here both leave the signal low.
  0x20: (r, out) => {
    out.pause(r.word() || 1);
  },
  // Set the signal level.
  0x2b: (r, out) => {
    r.offset += 4;
    out.level = r.byte() & 1;
  },
};

/** Length of the blocks that carry no signal (descriptions, groups…), from their header. */
const SKIPPED: Partial<Record<number, (r: Reader) => number>> = {
  0x21: (r) => r.byte(), // group start
  0x22: () => 0, // group end
  0x23: () => 2, // jump
  0x24: () => 2, // loop start (loops are played once)
  0x25: () => 0, // loop end
  0x26: (r) => r.word() * 2, // call sequence
  0x27: () => 0, // return
  0x28: (r) => r.word(), // select block
  0x2a: () => 4, // stop if 48K
  0x30: (r) => r.byte(), // text
  0x31: (r) => (r.offset++, r.byte()), // message
  0x32: (r) => r.word(), // archive info
  0x33: (r) => r.byte() * 3, // hardware type
  0x35: (r) => ((r.offset += 16), r.dword()), // custom info
  0x5a: () => 9, // glue
  0x19: (r) => r.dword(), // generalized data: not used by CPC software, skipped
};

/** Parses a .CDT / .TZX file. Throws if the data is not a tape image. */
export function parseTzx(bytes: Uint8Array): TapeImage {
  if (String.fromCharCode(...bytes.subarray(0, SIGNATURE.length)) !== SIGNATURE) {
    throw new Error('Not a tape image (.CDT / .TZX)');
  }
  const r = new Reader(bytes, HEADER_SIZE);
  const out = new SignalBuilder();
  while (r.offset < bytes.length) {
    const id = r.byte();
    const block = BLOCKS[id];
    const skip = SKIPPED[id];
    if (block) block(r, out);
    else if (skip) {
      // skip() reads the block's length fields first: add its result afterwards.
      const length = skip(r);
      r.offset += length;
    } else throw new Error(`Unsupported tape block &${id.toString(16).toUpperCase()}`);
  }
  return out.build();
}
