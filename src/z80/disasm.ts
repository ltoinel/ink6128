/**
 * Z80 disassembler, decoding opcodes the way the CPU does: by their x, y, z
 * fields (see "Decoding Z80 opcodes", z80.info). Covers every documented
 * instruction, the undocumented ones the CPC software relies on (IXH, SLL,
 * DD CB with a register copy), and prefixes that have no effect.
 */

export type ReadByte = (addr: number) => number;

export interface Instruction {
  address: number;
  /** Number of bytes, prefixes included. */
  length: number;
  bytes: number[];
  /** Assembly text, e.g. "LD A,(IX+5)", numbers in hexadecimal with &. */
  text: string;
}

const R = ['B', 'C', 'D', 'E', 'H', 'L', '(HL)', 'A'];
const RP = ['BC', 'DE', 'HL', 'SP'];
const RP2 = ['BC', 'DE', 'HL', 'AF'];
const CC = ['NZ', 'Z', 'NC', 'C', 'PO', 'PE', 'P', 'M'];
const ALU = ['ADD A,', 'ADC A,', 'SUB ', 'SBC A,', 'AND ', 'XOR ', 'OR ', 'CP '];
const ROT = ['RLC', 'RRC', 'RL', 'RR', 'SLA', 'SRA', 'SLL', 'SRL'];
const IM = ['0', '0', '1', '2', '0', '0', '1', '2'];
const BLOCK = [
  ['LDI', 'CPI', 'INI', 'OUTI'],
  ['LDD', 'CPD', 'IND', 'OUTD'],
  ['LDIR', 'CPIR', 'INIR', 'OTIR'],
  ['LDDR', 'CPDR', 'INDR', 'OTDR'],
];
const MISC_X0 = ['RLCA', 'RRCA', 'RLA', 'RRA', 'DAA', 'CPL', 'SCF', 'CCF'];

const hex8 = (v: number): string => `&${v.toString(16).toUpperCase().padStart(2, '0')}`;
const hex16 = (v: number): string => `&${v.toString(16).toUpperCase().padStart(4, '0')}`;

class Decoder {
  private offset: number;
  /** Index register in use: HL, IX or IY. */
  private index: 'HL' | 'IX' | 'IY' = 'HL';
  /** Displacement of an (IX+d) operand, read once. */
  private displacement: number | undefined;

  constructor(
    private readonly read: ReadByte,
    readonly address: number,
  ) {
    this.offset = address;
  }

  get length(): number {
    return (this.offset - this.address) & 0xffff;
  }

  next(): number {
    const v = this.read(this.offset & 0xffff) & 0xff;
    this.offset = (this.offset + 1) & 0xffff;
    return v;
  }

  private word(): string {
    const lo = this.next();
    return hex16(lo | (this.next() << 8));
  }

  private relative(): string {
    const d = this.next();
    return hex16((this.offset + ((d << 24) >> 24)) & 0xffff);
  }

  /** The memory operand (HL), or (IX+d) with its displacement. */
  private memory(): string {
    if (this.index === 'HL') return '(HL)';
    this.displacement ??= (this.next() << 24) >> 24;
    const d = this.displacement;
    return `(${this.index}${d < 0 ? '-' : '+'}${hex8(Math.abs(d))})`;
  }

  /** Register r; with an index prefix, H and L become IXH and IXL unless (IX+d) is also used. */
  private reg(r: number, plainHl = false): string {
    if (r === 6) return this.memory();
    if (this.index !== 'HL' && !plainHl && (r === 4 || r === 5)) return this.index + (r === 4 ? 'H' : 'L');
    return R[r];
  }

  private pair(p: number, table = RP): string {
    return p === 2 ? this.index : table[p];
  }

  decode(): string {
    const op = this.next();
    if (op === 0xdd || op === 0xfd) return this.prefixed(op === 0xdd ? 'IX' : 'IY');
    if (op === 0xed) return this.extended();
    if (op === 0xcb) return this.bits();
    return this.main(op);
  }

  private prefixed(index: 'IX' | 'IY'): string {
    const op = this.read(this.offset & 0xffff) & 0xff;
    // Another prefix (or ED) cancels this one: it is shown on its own.
    if (op === 0xdd || op === 0xfd || op === 0xed) return `NOP*`;
    this.index = index;
    this.next();
    if (op === 0xcb) return this.indexedBits();
    return this.main(op);
  }

  private main(op: number): string {
    const x = op >> 6;
    const y = (op >> 3) & 7;
    const z = op & 7;
    const p = y >> 1;
    const q = y & 1;
    if (x === 1) {
      if (op === 0x76) return 'HALT';
      // LD r,(IX+d) and LD (IX+d),r keep H and L as they are.
      const memoryOperand = y === 6 || z === 6;
      return `LD ${this.reg(y, memoryOperand)},${this.reg(z, memoryOperand)}`;
    }
    if (x === 2) return ALU[y] + this.reg(z);
    if (x === 0) return this.x0(y, z, p, q);
    return this.x3(y, z, p, q);
  }

  private x0(y: number, z: number, p: number, q: number): string {
    switch (z) {
      case 0:
        if (y === 0) return 'NOP';
        if (y === 1) return "EX AF,AF'";
        if (y === 2) return `DJNZ ${this.relative()}`;
        if (y === 3) return `JR ${this.relative()}`;
        return `JR ${CC[y - 4]},${this.relative()}`;
      case 1:
        return q === 0 ? `LD ${this.pair(p)},${this.word()}` : `ADD ${this.index},${this.pair(p)}`;
      case 2: {
        const operand = ['(BC)', '(DE)', '', ''][p];
        if (p === 2)
          return q === 0 ? `LD (${this.word()}),${this.index}` : `LD ${this.index},(${this.word()})`;
        if (p === 3) return q === 0 ? `LD (${this.word()}),A` : `LD A,(${this.word()})`;
        return q === 0 ? `LD ${operand},A` : `LD A,${operand}`;
      }
      case 3:
        return `${q === 0 ? 'INC' : 'DEC'} ${this.pair(p)}`;
      case 4:
        return `INC ${this.reg(y)}`;
      case 5:
        return `DEC ${this.reg(y)}`;
      case 6: {
        const target = this.reg(y); // reads d before n
        return `LD ${target},${hex8(this.next())}`;
      }
      default:
        return MISC_X0[y];
    }
  }

  private x3(y: number, z: number, p: number, q: number): string {
    switch (z) {
      case 0:
        return `RET ${CC[y]}`;
      case 1:
        if (q === 0) return `POP ${this.pair(p, RP2)}`;
        return ['RET', 'EXX', `JP (${this.index})`, `LD SP,${this.index}`][p];
      case 2:
        return `JP ${CC[y]},${this.word()}`;
      case 3:
        switch (y) {
          case 0:
            return `JP ${this.word()}`;
          case 2:
            return `OUT (${hex8(this.next())}),A`;
          case 3:
            return `IN A,(${hex8(this.next())})`;
          case 4:
            return `EX (SP),${this.index}`;
          case 5:
            return 'EX DE,HL';
          case 6:
            return 'DI';
          default:
            return 'EI';
        }
      case 4:
        return `CALL ${CC[y]},${this.word()}`;
      case 5:
        return q === 0 ? `PUSH ${this.pair(p, RP2)}` : `CALL ${this.word()}`;
      case 6:
        return ALU[y] + hex8(this.next());
      default:
        return `RST ${hex8(y * 8)}`;
    }
  }

  private bits(): string {
    const op = this.next();
    const y = (op >> 3) & 7;
    const operand = R[op & 7];
    return this.bitOperation(op >> 6, y, operand);
  }

  /** DD CB d op: the displacement comes before the operation byte. */
  private indexedBits(): string {
    const operand = this.memory();
    const op = this.next();
    const x = op >> 6;
    const y = (op >> 3) & 7;
    const z = op & 7;
    const text = this.bitOperation(x, y, operand);
    // Undocumented: the result is also copied into a register (not for BIT).
    return z === 6 || x === 1 ? text : `${text},${R[z]}`;
  }

  private bitOperation(x: number, y: number, operand: string): string {
    if (x === 0) return `${ROT[y]} ${operand}`;
    return `${['', 'BIT', 'RES', 'SET'][x]} ${y},${operand}`;
  }

  private extended(): string {
    const op = this.next();
    const x = op >> 6;
    const y = (op >> 3) & 7;
    const z = op & 7;
    const p = y >> 1;
    const q = y & 1;
    if (x === 2 && y >= 4 && z <= 3) return BLOCK[y - 4][z];
    if (x !== 1) return `NOP* (ED ${hex8(op)})`;
    switch (z) {
      case 0:
        return y === 6 ? 'IN (C)' : `IN ${R[y]},(C)`;
      case 1:
        return y === 6 ? 'OUT (C),0' : `OUT (C),${R[y]}`;
      case 2:
        return `${q === 0 ? 'SBC' : 'ADC'} HL,${RP[p]}`;
      case 3:
        return q === 0 ? `LD (${this.word()}),${RP[p]}` : `LD ${RP[p]},(${this.word()})`;
      case 4:
        return 'NEG';
      case 5:
        return y === 1 ? 'RETI' : 'RETN';
      case 6:
        return `IM ${IM[y]}`;
      default:
        return ['LD I,A', 'LD R,A', 'LD A,I', 'LD A,R', 'RRD', 'RLD', 'NOP*', 'NOP*'][y];
    }
  }
}

/** Decodes the instruction at the address. */
export function disassemble(read: ReadByte, address: number): Instruction {
  const decoder = new Decoder(read, address & 0xffff);
  const text = decoder.decode();
  const bytes = Array.from({ length: decoder.length }, (_, i) => read((address + i) & 0xffff) & 0xff);
  return { address: address & 0xffff, length: decoder.length, bytes, text };
}

/** Decodes count instructions from the address on. */
export function disassembleRange(read: ReadByte, address: number, count: number): Instruction[] {
  const lines: Instruction[] = [];
  for (let addr = address; lines.length < count;) {
    const line = disassemble(read, addr);
    lines.push(line);
    addr = (addr + line.length) & 0xffff;
  }
  return lines;
}

/**
 * Finds where to start disassembling so that the target address is reached
 * about `before` instructions later. Instructions have variable lengths, so
 * this tries the candidate starts and keeps one whose decoding lands on the
 * target exactly.
 */
export function startBefore(read: ReadByte, target: number, before: number): number {
  for (let distance = before * 4; distance >= 1; distance--) {
    const start = (target - distance) & 0xffff;
    let addr = start;
    let count = 0;
    while (((target - addr) & 0xffff) > 0 && ((target - addr) & 0xffff) <= distance) {
      addr = (addr + disassemble(read, addr).length) & 0xffff;
      count++;
    }
    if (addr === target && count <= before) return start;
  }
  return target;
}

export { hex8, hex16 };
