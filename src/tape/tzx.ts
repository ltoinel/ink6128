/**
 * Reader for TZX tape images; .CDT files are TZX files holding CPC software.
 * A tape becomes a list of signal segments: how long the signal stays at a
 * level, in CPC T-states (4 MHz). Block layouts and levels follow the TZX 1.20
 * specification.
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
  /**
   * Ids of the blocks that may hold signal but were not played: a CSW
   * recording compressed with zlib, a malformed generalized data block, or a
   * block this reader does not know. The rest of the tape plays; a caller can
   * say the tape may not load.
   */
  readonly skippedBlocks: readonly number[];
}

/**
 * The most signal segments a tape may hold. A block a few bytes long can ask
 * for 65535 pulses (a pure tone, a pilot), so a crafted file of a few MB could
 * otherwise ask for billions. Sixteen million is over an hour of signal at the
 * CPC's 2000 baud: two pulses a bit, about 1 MB of data, far more than any tape.
 */
export const MAX_TAPE_SEGMENTS = 16_000_000;
/**
 * The most steps the reader takes: blocks played (loops play them again),
 * pulses (zero-length ones store nothing), samples and symbols. It bounds the
 * time a crafted file can hold the page to a fraction of a second, while
 * leaving room for a tape of MAX_TAPE_SEGMENTS pulses.
 */
export const MAX_TAPE_WORK = 2 * MAX_TAPE_SEGMENTS;
/** The first size of the segment arrays, doubled as they fill. */
const INITIAL_SEGMENTS = 1 << 16;

const tooLong = (): Error =>
  new Error(`Tape too long: more than ${MAX_TAPE_SEGMENTS.toLocaleString('en')} pulses`);

/** TZX T-states to CPC T-states. */
const cpcStates = (tzxStates: number): number => Math.round((tzxStates * CPC_CLOCK) / TZX_CLOCK);

/**
 * Collects segments. `level` is the TZX "current pulse level": the level the
 * next pulse holds. After a pulse it is the opposite of the level played, so
 * the next pulse starts with an edge.
 */
class SignalBuilder {
  private durations = new Int32Array(INITIAL_SEGMENTS);
  private levels = new Uint8Array(INITIAL_SEGMENTS);
  private length = 0;
  private work = 0;
  readonly blockStarts: number[] = [];
  readonly skippedBlocks: number[] = [];
  level = 0;

  /** Counts the reader's steps, refusing a file that asks for too many. */
  spend(steps: number): void {
    this.work += steps;
    if (this.work > MAX_TAPE_WORK) throw tooLong();
  }

  pulse(tzxStates: number): void {
    this.edge(cpcStates(tzxStates));
  }

  /** A pulse given in CPC T-states: holds the current level, then the signal flips. */
  edge(states: number): void {
    this.hold(states, this.level);
    this.level ^= 1;
  }

  /**
   * `count` pulses of one length. Zero-length pulses store nothing: only the
   * number of flips counts, so they take no time to read.
   */
  tone(tzxStates: number, count: number): void {
    const states = cpcStates(tzxStates);
    if (states <= 0) {
      this.level ^= count & 1;
      return;
    }
    for (let i = 0; i < count; i++) this.edge(states);
  }

  hold(states: number, level: number): void {
    this.spend(1);
    if (states <= 0) return;
    if (this.length === this.durations.length) this.grow();
    this.durations[this.length] = states;
    this.levels[this.length++] = level;
  }

  /** The level of the last segment played, or the current level before any. */
  get lastLevel(): number {
    return this.length > 0 ? this.levels[this.length - 1] : this.level;
  }

  /** Doubles the arrays, up to the limit: a longer tape is refused. */
  private grow(): void {
    if (this.length >= MAX_TAPE_SEGMENTS) throw tooLong();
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
      skippedBlocks: this.skippedBlocks,
    };
  }
}

/** Reads little-endian fields; past the end of the file, every byte reads 0. */
class Reader {
  constructor(
    readonly bytes: Uint8Array,
    public offset: number,
  ) {}
  byte(): number {
    return this.offset < this.bytes.length ? this.bytes[this.offset++] : (this.offset++, 0);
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
  out.tone(timing.pilot, timing.pilotCount);
  out.pulse(timing.sync1);
  out.pulse(timing.sync2);
  out.data(data, timing.zero, timing.one, lastBits);
  out.pause(pause);
}

/**
 * Block 0x15, direct recording: one bit per sample, most significant first,
 * 1 for high. A run of equal samples makes one segment.
 */
function directRecording(r: Reader, out: SignalBuilder): void {
  const sampleStates = r.word();
  const pause = r.word();
  const lastBits = r.byte();
  const samples = r.take(r.triple());
  const sampleLength = (sampleStates * CPC_CLOCK) / TZX_CLOCK;
  let level = out.level;
  let start = 0;
  let end = 0;
  const flush = (): void => {
    // Rounded from the block's start, so rounding does not drift over long runs.
    out.hold(Math.round(end * sampleLength) - Math.round(start * sampleLength), level);
    start = end;
  };
  samples.forEach((byte, i) => {
    const bits = i === samples.length - 1 ? lastBits : 8;
    out.spend(bits);
    for (let bit = 0; bit < bits; bit++) {
      const sample = (byte >> (7 - bit)) & 1;
      if (sample !== level && end > start) flush();
      level = sample;
      end++;
    }
  });
  if (end > start) flush();
  // TZX 1.20: after a direct recording, the current pulse level is the last level played.
  out.level = level;
  out.pause(pause);
}

/** CSW compression type (CSW v2) of block 0x18: run-length encoded pulses. */
const CSW_RLE = 1;

/**
 * Block 0x18, CSW v2 recording. RLE data holds the length of each pulse in
 * samples, a 0 byte being followed by a 32-bit length. Z-RLE data is zlib
 * compressed, which this reader does not inflate: such a block is skipped.
 */
function cswRecording(r: Reader, out: SignalBuilder): void {
  const end = r.dword() + r.offset;
  const pause = r.word();
  const rate = r.triple();
  const compression = r.byte();
  r.offset += 4; // the number of pulses, only a check of the data
  if (compression !== CSW_RLE || rate === 0) out.skippedBlocks.push(0x18);
  else {
    const data = new Reader(r.bytes.subarray(0, end), r.offset);
    let samples = 0;
    let time = 0;
    while (data.offset < data.bytes.length) {
      samples += data.byte() || data.dword();
      // Rounded from the block's start, so rounding does not drift.
      const next = Math.round((samples * CPC_CLOCK) / rate);
      out.edge(next - time);
      time = next;
    }
    // TZX 1.20: after a CSW recording, the current pulse level is the last level played.
    if (samples > 0) out.level ^= 1;
  }
  r.offset = end;
  out.pause(pause);
}

/** Symbol flags of block 0x19, bits 0-1: the level of the symbol's first pulse. */
const SYMBOL_LEVEL_MASK = 0x03;
/** Opposite to the current level: an edge, as usual. */
const SYMBOL_EDGE = 0;
/** Same as the current level: no edge, the previous pulse goes on. */
const SYMBOL_SAME = 1;
/** Forced low; 3 forces high. */
const SYMBOL_LOW = 2;

interface TapeSymbol {
  readonly flags: number;
  readonly pulses: readonly number[];
}

/** An alphabet of block 0x19 (SYMDEF): each symbol's flags, then its pulse lengths. */
function readAlphabet(r: Reader, size: number, maxPulses: number): TapeSymbol[] {
  return Array.from({ length: size }, () => ({
    flags: r.byte(),
    pulses: Array.from({ length: maxPulses }, () => r.word()),
  }));
}

/** Plays one symbol of block 0x19; a zero-length pulse ends a shorter symbol. */
function playSymbol(out: SignalBuilder, symbol: TapeSymbol | undefined): void {
  out.spend(1);
  if (!symbol) return;
  const start = symbol.flags & SYMBOL_LEVEL_MASK;
  if (start === SYMBOL_SAME) out.level = out.lastLevel;
  else if (start !== SYMBOL_EDGE) out.level = start === SYMBOL_LOW ? 0 : 1;
  for (const pulse of symbol.pulses) {
    if (pulse === 0) break;
    out.pulse(pulse);
  }
}

/**
 * Block 0x19, generalized data: the pilot and sync as runs of symbols (PRLE),
 * then the data as symbols of NB = ceiling(log2(ASD)) bits, most significant first.
 */
function generalizedData(r: Reader, out: SignalBuilder): void {
  const end = r.dword() + r.offset;
  const pause = r.word();
  const pilotSymbols = r.dword();
  const pilotPulses = r.byte();
  const pilotAlphabet = r.byte() || 256;
  const dataSymbols = r.dword();
  const dataPulses = r.byte();
  const dataAlphabet = r.byte() || 256;
  const alphabetSize = (size: number, pulses: number): number => size * (1 + 2 * pulses);
  const bits = Math.ceil(Math.log2(dataAlphabet));
  const size =
    (pilotSymbols > 0 ? alphabetSize(pilotAlphabet, pilotPulses) + 3 * pilotSymbols : 0) +
    (dataSymbols > 0 ? alphabetSize(dataAlphabet, dataPulses) + Math.ceil((bits * dataSymbols) / 8) : 0);
  if (r.offset + size > end || end > r.bytes.length) {
    // The tables do not fit in the block: a damaged block, not played.
    out.skippedBlocks.push(0x19);
    r.offset = end;
    return;
  }
  out.markBlock();
  if (pilotSymbols > 0) {
    const alphabet = readAlphabet(r, pilotAlphabet, pilotPulses);
    for (let i = 0; i < pilotSymbols; i++) {
      const symbol = alphabet[r.byte()] as TapeSymbol | undefined;
      const repeat = r.word();
      for (let n = 0; n < repeat; n++) playSymbol(out, symbol);
    }
  }
  if (dataSymbols > 0) {
    const alphabet = readAlphabet(r, dataAlphabet, dataPulses);
    for (let i = 0; i < dataSymbols; i++) {
      let symbol = 0;
      for (let b = 0; b < bits; b++) {
        const bit = i * bits + b;
        symbol = (symbol << 1) | ((r.bytes[r.offset + (bit >> 3)] >> (7 - (bit & 7))) & 1);
      }
      playSymbol(out, alphabet[symbol]);
    }
  }
  r.offset = end;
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
    out.tone(length, r.word());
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
  0x15: directRecording,
  0x18: cswRecording,
  0x19: generalizedData,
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
  0x26: (r) => r.word() * 2, // call sequence
  0x27: () => 0, // return
  0x28: (r) => r.word(), // select block
  0x2a: () => 4, // stop if 48K
  0x30: (r) => r.byte(), // text
  0x31: (r) => (r.offset++, r.byte()), // message
  0x32: (r) => r.word(), // archive info
  0x33: (r) => r.byte() * 3, // hardware type
  0x34: () => 8, // emulation info (deprecated)
  0x35: (r) => ((r.offset += 16), r.dword()), // custom info
  0x40: (r) => (r.offset++, r.triple()), // snapshot (deprecated): its type, then its length
  0x5a: () => 9, // glue
};

/** Loop start, followed by the number of repetitions, and loop end (TZX 1.20: loops do not nest). */
const LOOP_START = 0x24;
const LOOP_END = 0x25;

/** Parses a .CDT / .TZX file. Throws if the data is not a tape image, or asks for too long a signal. */
export function parseTzx(bytes: Uint8Array): TapeImage {
  if (String.fromCharCode(...bytes.subarray(0, SIGNATURE.length)) !== SIGNATURE) {
    throw new Error('Not a tape image (.CDT / .TZX)');
  }
  const r = new Reader(bytes, HEADER_SIZE);
  const out = new SignalBuilder();
  // The open loop: where its first block starts, and how many more times it plays.
  let loop: { start: number; left: number } | undefined;
  while (r.offset < bytes.length) {
    out.spend(1);
    const id = r.byte();
    const block = BLOCKS[id];
    const skip = SKIPPED[id];
    if (block) block(r, out);
    else if (id === LOOP_START) {
      const repetitions = r.word();
      loop = { start: r.offset, left: repetitions - 1 };
    } else if (id === LOOP_END) {
      if (loop && loop.left > 0) {
        loop.left--;
        r.offset = loop.start;
      } else loop = undefined;
    } else if (skip) {
      // skip() reads the block's length fields first: add its result afterwards.
      const length = skip(r);
      r.offset += length;
    } else {
      // TZX 1.20 extension rule: an unknown block starts with its 32-bit length.
      out.skippedBlocks.push(id);
      const length = r.dword();
      r.offset += length;
    }
  }
  return out.build();
}
