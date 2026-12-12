import type { Cpc } from './cpc';
import { disassemble, disassembleRange, hex16, startBefore, type Instruction } from '../z80/disasm';
import { FLAG_C, FLAG_H, FLAG_N, FLAG_PV, FLAG_S, FLAG_Z } from '../z80/z80';
import type { SymbolTable } from './symbols';

export interface Register {
  name: string;
  value: number;
  /** Number of hexadecimal digits. */
  digits: 2 | 4;
}

export interface MemoryRow {
  address: number;
  bytes: number[];
  /** Printable characters, a dot for the others. */
  text: string;
}

/** Instructions that come back to the next one after a detour: step over runs them in full. */
const RETURNING = /^(CALL|RST|DJNZ|HALT|LDIR|LDDR|CPIR|CPDR|INIR|INDR|OTIR|OTDR)\b/;

const FLAGS: [string, number][] = [
  ['S', FLAG_S],
  ['Z', FLAG_Z],
  ['H', FLAG_H],
  ['P/V', FLAG_PV],
  ['N', FLAG_N],
  ['C', FLAG_C],
];

/**
 * What the debugger panel shows and does, on top of the machine's
 * breakpoints and single step: registers, disassembly, memory, step over.
 */
export class Debugger {
  /** A breakpoint set by step over, removed when it is reached. */
  private temporary: number | undefined;

  constructor(private readonly cpc: Cpc) {}

  /** Reads memory as the Z80 sees it now (current ROM and RAM banking). */
  readonly read = (addr: number): number => this.cpc.memory.read(addr & 0xffff);

  registers(): Register[] {
    const cpu = this.cpc.cpu;
    const pair = (hi: number, lo: number): number => (hi << 8) | lo;
    return [
      { name: 'AF', value: cpu.af, digits: 4 },
      { name: 'BC', value: cpu.bc, digits: 4 },
      { name: 'DE', value: cpu.de, digits: 4 },
      { name: 'HL', value: cpu.hl, digits: 4 },
      { name: 'IX', value: cpu.ix, digits: 4 },
      { name: 'IY', value: cpu.iy, digits: 4 },
      { name: 'SP', value: cpu.sp, digits: 4 },
      { name: 'PC', value: cpu.pc, digits: 4 },
      { name: "AF'", value: pair(cpu.a_, cpu.f_), digits: 4 },
      { name: "BC'", value: pair(cpu.b_, cpu.c_), digits: 4 },
      { name: "DE'", value: pair(cpu.d_, cpu.e_), digits: 4 },
      { name: "HL'", value: pair(cpu.h_, cpu.l_), digits: 4 },
      { name: 'I', value: cpu.i, digits: 2 },
      { name: 'R', value: cpu.r, digits: 2 },
    ];
  }

  /** Flags of F, set or not, in the order S Z H P/V N C. */
  flags(): { name: string; set: boolean }[] {
    return FLAGS.map(([name, mask]) => ({ name, set: (this.cpc.cpu.f & mask) !== 0 }));
  }

  /** Interrupt state, e.g. "IM 1 · EI" or "IM 1 · DI · HALT". */
  interruptState(): string {
    const cpu = this.cpc.cpu;
    return [`IM ${cpu.im}`, cpu.iff1 ? 'EI' : 'DI', ...(cpu.halted ? ['HALT'] : [])].join(' · ');
  }

  /** Lines of disassembly around an address (by default the PC), a few before it. */
  disassembly(count: number, around = this.cpc.cpu.pc, before = Math.floor(count / 3)): Instruction[] {
    return disassembleRange(this.read, startBefore(this.read, around, before), count);
  }

  /** The words on top of the stack. */
  stack(count = 8): { address: number; value: number }[] {
    const sp = this.cpc.cpu.sp;
    return Array.from({ length: count }, (_, i) => {
      const address = (sp + 2 * i) & 0xffff;
      return { address, value: this.read(address) | (this.read(address + 1) << 8) };
    });
  }

  memory(address: number, rows: number, width = 16): MemoryRow[] {
    return Array.from({ length: rows }, (_, row) => {
      const start = (address + row * width) & 0xffff;
      const bytes = Array.from({ length: width }, (_, i) => this.read(start + i));
      const text = bytes.map((b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.')).join('');
      return { address: start, bytes, text };
    });
  }

  toggleBreakpoint(address: number): boolean {
    const breakpoints = this.cpc.breakpoints;
    if (breakpoints.has(address) && address !== this.temporary) breakpoints.delete(address);
    else {
      breakpoints.add(address);
      if (address === this.temporary) this.temporary = undefined; // now the user's
      return true;
    }
    return false;
  }

  /** User breakpoints, in address order. */
  breakpoints(): number[] {
    return [...this.cpc.breakpoints].filter((a) => a !== this.temporary).sort((a, b) => a - b);
  }

  /** Executes one instruction. */
  stepInto(): void {
    this.clearTemporary();
    this.cpc.stepInstruction();
  }

  /**
   * Steps over a CALL, RST, DJNZ or block instruction: returns true when the
   * machine must run until the following instruction (a temporary breakpoint
   * is set there); otherwise the instruction has been executed.
   */
  stepOver(): boolean {
    const instruction = disassemble(this.read, this.cpc.cpu.pc);
    if (!RETURNING.test(instruction.text)) {
      this.stepInto();
      return false;
    }
    this.clearTemporary();
    const next = (instruction.address + instruction.length) & 0xffff;
    if (!this.cpc.breakpoints.has(next)) {
      this.cpc.breakpoints.add(next);
      this.temporary = next;
    }
    // Leave the current instruction first, in case it is itself a breakpoint.
    this.cpc.stepInstruction();
    // Already there (DJNZ or LDIR at their last turn), unless waiting in HALT for an interrupt.
    if (this.cpc.cpu.pc === next && !this.cpc.cpu.halted) {
      this.clearTemporary();
      return false;
    }
    return true;
  }

  /** To call when the machine stopped: removes the step over breakpoint. */
  stopped(): void {
    this.clearTemporary();
  }

  private clearTemporary(): void {
    if (this.temporary !== undefined) this.cpc.breakpoints.delete(this.temporary);
    this.temporary = undefined;
  }
}

/**
 * Reads an address typed by the user: &C000, $C000, #C000, 0xC000 or C000
 * are hexadecimal; a register name (PC, SP, HL…) gives its value; a label of
 * the running disc's program (kill_ship) gives its address. A name that also
 * reads as a register or a hexadecimal number (BC, FACE) is taken as one, as before.
 */
export function parseAddress(
  text: string,
  registers: readonly Register[] = [],
  symbols?: SymbolTable,
): number | undefined {
  const value = text.trim().toUpperCase();
  const register = registers.find((r) => r.name === value);
  if (register) return register.value;
  const match = /^(?:&|\$|#|0X)?([0-9A-F]{1,4})$/.exec(value);
  return match ? parseInt(match[1], 16) : symbols?.address(value);
}

export { hex16 };
