/**
 * CPC wait states. The Gate Array shares the memory with the video and only
 * lets the Z80 access the bus during one T-state out of four: it holds /WAIT
 * low otherwise. The Z80 samples /WAIT at a fixed point of each bus cycle
 * (T2 of a memory cycle, the automatic wait state of an I/O cycle), so every
 * access is delayed until that point falls on the free T-state.
 *
 * Given what an instruction did on the bus, this computes how long it really
 * takes on a CPC, in microseconds (four T-states). Examples, matching the
 * CPC timing tables: NOP 1, PUSH 4, OUT (C),r 4, OUT (n),A 3, EX (SP),HL 6.
 */
import { T_STATES_PER_US } from './clock';

export type AccessKind = 'mem' | 'io';

export interface Access {
  kind: AccessKind;
  /** Whether the access writes (memory write, OUT). */
  write: boolean;
  /** Value read or written: identifies the opcode bytes. */
  value: number;
}

/** A memory cycle lasts 3 T-states and samples /WAIT at its second T-state. */
const MEMORY = { length: 3, sample: 1 } as const;
/** An I/O cycle lasts 4 T-states (with its automatic wait state) and samples /WAIT at the third. */
const IO = { length: 4, sample: 2 } as const;
/** The free T-state in each group of four (the instruction starts at phase 0). */
const BUS_PHASE = 1;
/** An opcode fetch (M1) is a memory cycle plus one T-state to refresh the DRAM. */
const M1_EXTRA = 1;

/** Opcodes whose first machine cycle is longer than 4 T-states and is followed by bus accesses. */
const LONG_M1_MAIN = new Set([
  0x10, // DJNZ
  0xc0,
  0xc8,
  0xd0,
  0xd8,
  0xe0,
  0xe8,
  0xf0,
  0xf8, // RET cc
  0xc5,
  0xd5,
  0xe5,
  0xf5, // PUSH
  0xc7,
  0xcf,
  0xd7,
  0xdf,
  0xe7,
  0xef,
  0xf7,
  0xff, // RST
]);
/** INI, IND, OUTI, OUTD and their repeating forms: the second opcode fetch lasts 5 T-states. */
const LONG_M1_ED = new Set([0xa2, 0xa3, 0xaa, 0xab, 0xb2, 0xb3, 0xba, 0xbb]);
/** Main opcodes using (HL), which become (IX+d) with a DD/FD prefix. */
function usesHl(op: number): boolean {
  if (op === 0x34 || op === 0x35 || op === 0x36) return true;
  if (op === 0x76) return false; // HALT
  if (op >= 0x40 && op < 0x80) return (op & 7) === 6 || ((op >> 3) & 7) === 6;
  return op >= 0x80 && op < 0xc0 && (op & 7) === 6;
}
const isIndexPrefix = (b: number): boolean => b === 0xdd || b === 0xfd;

/** Lookup tables, by opcode: this runs for every instruction. */
const longM1Main = Uint8Array.from({ length: 256 }, (_, op) => (LONG_M1_MAIN.has(op) ? 1 : 0));
const longM1Ed = Uint8Array.from({ length: 256 }, (_, op) => (LONG_M1_ED.has(op) ? 1 : 0));
const indexedHl = Uint8Array.from({ length: 256 }, (_, op) => (usesHl(op) ? 1 : 0));
/** ED A0-A3, A8-AB, B0-B3, B8-BB: the block transfer, search and I/O instructions. */
const BLOCK_ED_MASK = 0xe4;
const BLOCK_ED = 0xa0;
const blockEd = Uint8Array.from({ length: 256 }, (_, op) => ((op & BLOCK_ED_MASK) === BLOCK_ED ? 1 : 0));

const MAX_ACCESSES = 32;
/**
 * The length of an instruction depends only on its bus pattern: the kind and
 * direction of each access, its opcode and prefix bytes, its M1 count and its
 * T-states. The lengths of patterns with up to this many accesses (nearly
 * every instruction) are kept: the emulation looks them up rather than
 * working them out again for every instruction (under coverage, that took
 * about a third of the emulation).
 */
const MEMO_ACCESSES = 6;
const MEMO_M1 = 3;
const MEMO_T_STATES = 31;
const lengths = new Map<number, number>();
const NONE = -1;

/**
 * Records the bus accesses of the instruction being executed, then works out
 * when each of them happened and how long the instruction lasted.
 * Arrays are reused: this runs for every instruction.
 */
export class BusTimer {
  private readonly io = new Uint8Array(MAX_ACCESSES);
  private readonly writes = new Uint8Array(MAX_ACCESSES);
  private readonly values = new Uint8Array(MAX_ACCESSES);
  /** Internal T-states placed just before each access (index = count: after the last). */
  private readonly before = new Int16Array(MAX_ACCESSES + 1);
  count = 0;
  /** Set when the instruction was an interrupt acknowledge: its timing is approximated. */
  interrupt = false;

  reset(): void {
    this.count = 0;
    this.interrupt = false;
  }

  record(kind: AccessKind, write: boolean, value: number): void {
    if (this.count >= MAX_ACCESSES) return;
    this.io[this.count] = kind === 'io' ? 1 : 0;
    this.writes[this.count] = write ? 1 : 0;
    this.values[this.count] = value;
    this.count++;
  }

  /**
   * Microseconds from the start of the instruction to the moment the latest
   * access reached the bus (the internal states before writes are not known yet).
   */
  latestAccessUs(m1Count: number): number {
    this.place(m1Count);
    return Math.floor(this.timeline(m1Count, this.count, true) / T_STATES_PER_US);
  }

  /** Length of the instruction on a CPC, in microseconds. */
  instructionUs(m1Count: number, tStates: number): number {
    const { count } = this;
    if (count > MEMO_ACCESSES || m1Count < 1 || m1Count > MEMO_M1 || tStates > MEMO_T_STATES) {
      return this.workOutUs(m1Count, tStates);
    }
    // the pattern as a number: 2 bits an access, then the count, M1s, T-states, opcode, prefix
    let key = 0;
    for (let i = 0; i < count; i++) key = key * 4 + this.io[i] * 2 + this.writes[i];
    key = ((key * 8 + count) * 4 + m1Count) * 32 + tStates;
    key = (key * 256 + this.values[m1Count - 1]) * 256 + (m1Count >= 2 ? this.values[m1Count - 2] : 0);
    let us = lengths.get(key);
    if (us === undefined) {
      us = this.workOutUs(m1Count, tStates);
      lengths.set(key, us);
    }
    return us;
  }

  private workOutUs(m1Count: number, tStates: number): number {
    const fallback = Math.ceil(tStates / T_STATES_PER_US);
    let busStates = 0;
    for (let i = 0; i < this.count; i++) busStates += this.io[i] ? IO.length : MEMORY.length;
    let internal = tStates - busStates - m1Count * M1_EXTRA;
    if (m1Count < 1 || m1Count > this.count || internal < 0) return fallback;
    internal -= this.place(m1Count);
    if (internal < 0) return fallback;
    let firstWrite = NONE;
    if (!this.blockInstruction(m1Count)) {
      for (let i = m1Count; i < this.count && firstWrite === NONE; i++) if (this.writes[i]) firstWrite = i;
    }
    this.before[firstWrite === NONE ? this.count : firstWrite] += internal;
    return Math.ceil(this.timeline(m1Count, this.count, false) / T_STATES_PER_US);
  }

  /**
   * LDI, CPI, INI, OUTI and the others of the ED A0-BB block: their internal
   * T-states (the 2 that end the LDI write cycle, the 5 of CPI, and the 5 a
   * repeating form spends moving PC back) all follow the last bus access
   * (Zilog Z80 CPU User Manual, block transfer and I/O instruction timing).
   * Placed before the write, they would push OTIR's OUT to a later slot.
   */
  private blockInstruction(m1Count: number): boolean {
    return m1Count >= 2 && this.values[m1Count - 2] === 0xed && blockEd[this.values[m1Count - 1]] === 1;
  }

  /** Bus time: each access waits for /WAIT to be sampled on the free T-state. */
  private timeline(m1Count: number, upTo: number, startOfLast: boolean): number {
    let time = 0;
    for (let i = 0; i < upTo; i++) {
      time += this.before[i];
      const cycle = this.io[i] ? IO : MEMORY;
      time += (BUS_PHASE - time - cycle.sample) & 3; // stretch to the free T-state
      if (startOfLast && i === upTo - 1) return time + cycle.sample;
      time += cycle.length + (i < m1Count ? M1_EXTRA : 0);
    }
    return time + this.before[upTo];
  }

  /**
   * Places the internal T-states whose position is fixed by the instruction;
   * returns how many were placed.
   */
  private place(m1Count: number): number {
    for (let i = 0; i <= this.count; i++) this.before[i] = 0;
    const op = m1Count >= 1 ? this.values[m1Count - 1] : 0;
    const prefix = m1Count >= 2 ? this.values[m1Count - 2] : NONE;
    let index = NONE;
    let states = 0;
    if (m1Count === 1 && longM1Main[op]) {
      index = 1;
      states = 1;
    } else if (prefix === 0xed && longM1Ed[op]) {
      index = m1Count;
      states = 1;
    } else if (isIndexPrefix(prefix) && op === 0xcb) {
      // DD CB d op: two T-states to decode the operation byte.
      index = m1Count + 2;
      states = 2;
    } else if (isIndexPrefix(prefix) && indexedHl[op]) {
      // LD (IX+d),n adds IX+d while reading n; the others need 5 T-states after reading d.
      index = op === 0x36 ? m1Count + 2 : m1Count + 1;
      states = op === 0x36 ? 2 : 5;
    }
    if (index !== NONE) this.before[Math.min(index, this.count)] += states;
    return states;
  }
}

/** Length on a CPC, in microseconds, of an instruction that made these accesses. */
export function instructionMicroseconds(
  accesses: readonly Access[],
  m1Count: number,
  tStates: number,
): number {
  const timer = new BusTimer();
  for (const access of accesses) timer.record(access.kind, access.write, access.value);
  return timer.instructionUs(m1Count, tStates);
}
