import { describe, expect, it } from 'vitest';
import { FLAG_C, FLAG_H, FLAG_N, FLAG_PV, FLAG_S, FLAG_Z, Z80 } from '../src/z80/z80';

interface Machine {
  cpu: Z80;
  mem: Uint8Array;
  /** Every port write, as [port, value]. */
  outputs: [number, number][];
  /** Every port read. */
  inputs: number[];
  acks: { count: number };
  /** Executes a number of instructions and returns the T-states they took. */
  run(steps: number): number;
}

function machine(program: number[], origin = 0): Machine {
  const mem = new Uint8Array(0x10000);
  mem.set(program, origin);
  const outputs: [number, number][] = [];
  const inputs: number[] = [];
  const acks = { count: 0 };
  const cpu = new Z80({
    read: (addr) => mem[addr],
    write: (addr, value) => {
      mem[addr] = value;
    },
    ioRead: (port) => {
      inputs.push(port);
      return 0xff;
    },
    ioWrite: (port, value) => {
      outputs.push([port, value]);
    },
    interruptAck: () => {
      acks.count++;
    },
  });
  cpu.pc = origin;
  cpu.sp = 0x8000;
  const run = (steps: number): number => {
    let tStates = 0;
    for (let i = 0; i < steps; i++) tStates += cpu.step();
    return tStates;
  };
  return { cpu, mem, outputs, inputs, acks, run };
}

/** Runs a program to completion, one step per listed instruction. */
function exec(...instructions: number[][]): Machine {
  const m = machine(instructions.flat());
  m.run(instructions.length);
  return m;
}

const flag = (cpu: Z80, mask: number): boolean => (cpu.f & mask) !== 0;

describe('Z80 8-bit arithmetic and logic', () => {
  it('adds and sets carry, half-carry and zero', () => {
    const { cpu } = exec([0x3e, 0xff], [0xc6, 0x01]); // LD A,&FF ; ADD A,1
    expect(cpu.a).toBe(0);
    expect([flag(cpu, FLAG_Z), flag(cpu, FLAG_C), flag(cpu, FLAG_H)]).toEqual([true, true, true]);
  });

  it('detects signed overflow', () => {
    const { cpu } = exec([0x3e, 0x7f], [0xc6, 0x01]);
    expect(cpu.a).toBe(0x80);
    expect([flag(cpu, FLAG_PV), flag(cpu, FLAG_S)]).toEqual([true, true]);
  });

  it('subtracts and sets N and half-borrow', () => {
    const { cpu } = exec([0x3e, 0x10], [0xd6, 0x01]); // SUB 1
    expect(cpu.a).toBe(0x0f);
    expect([flag(cpu, FLAG_N), flag(cpu, FLAG_H), flag(cpu, FLAG_C)]).toEqual([true, true, false]);
  });

  it('includes the carry in ADC and SBC', () => {
    expect(exec([0x37], [0x3e, 0x05], [0xce, 0x02]).cpu.a).toBe(8); // SCF ; ADC A,2
    expect(exec([0x37], [0x3e, 0x05], [0xde, 0x02]).cpu.a).toBe(2); // SCF ; SBC A,2
  });

  it('performs AND, XOR and OR', () => {
    const and = exec([0x3e, 0xf0], [0xe6, 0x3c]).cpu;
    expect([and.a, flag(and, FLAG_H)]).toEqual([0x30, true]);
    expect(exec([0x3e, 0xff], [0xee, 0x0f]).cpu.a).toBe(0xf0);
    expect(exec([0x3e, 0xf0], [0xf6, 0x0f]).cpu.a).toBe(0xff);
  });

  it('compares without changing A', () => {
    const equal = exec([0x3e, 0x05], [0xfe, 0x05]).cpu;
    expect([equal.a, flag(equal, FLAG_Z)]).toEqual([5, true]);
    const less = exec([0x3e, 0x05], [0xfe, 0x06]).cpu;
    expect([flag(less, FLAG_Z), flag(less, FLAG_C)]).toEqual([false, true]);
  });

  it('operates on registers and on (HL)', () => {
    // LD HL,&2000 ; LD (HL),3 ; LD B,4 ; XOR A ; ADD A,B ; ADD A,(HL)
    const { cpu } = exec([0x21, 0x00, 0x20], [0x36, 0x03], [0x06, 0x04], [0xaf], [0x80], [0x86]);
    expect(cpu.a).toBe(7);
  });

  it('adjusts BCD results with DAA after additions and subtractions', () => {
    expect(exec([0x3e, 0x19], [0xc6, 0x28], [0x27]).cpu.a).toBe(0x47); // 19 + 28
    expect(exec([0x3e, 0x42], [0xd6, 0x13], [0x27]).cpu.a).toBe(0x29); // 42 - 13
    const carry = exec([0x3e, 0x99], [0xc6, 0x01], [0x27]).cpu; // 99 + 1 = (1)00
    expect([carry.a, flag(carry, FLAG_C)]).toEqual([0, true]);
  });

  it('increments and decrements with overflow but without touching carry', () => {
    const inc = exec([0x37], [0x06, 0x7f], [0x04]).cpu; // SCF ; LD B,&7F ; INC B
    expect([inc.b, flag(inc, FLAG_PV), flag(inc, FLAG_C)]).toEqual([0x80, true, true]);
    const dec = exec([0x06, 0x80], [0x05]).cpu;
    expect([dec.b, flag(dec, FLAG_PV), flag(dec, FLAG_N)]).toEqual([0x7f, true, true]);
  });

  it('increments and decrements memory', () => {
    const { mem } = exec([0x21, 0x00, 0x20], [0x34], [0x34], [0x35]); // INC (HL) x2 ; DEC (HL)
    expect(mem[0x2000]).toBe(1);
  });

  it('negates A', () => {
    const { cpu } = exec([0x3e, 0x01], [0xed, 0x44]);
    expect([cpu.a, flag(cpu, FLAG_C), flag(cpu, FLAG_N)]).toEqual([0xff, true, true]);
  });

  it('rotates the accumulator', () => {
    const rlca = exec([0x3e, 0x81], [0x07]).cpu;
    expect([rlca.a, flag(rlca, FLAG_C)]).toEqual([0x03, true]);
    const rrca = exec([0x3e, 0x81], [0x0f]).cpu;
    expect([rrca.a, flag(rrca, FLAG_C)]).toEqual([0xc0, true]);
    const rla = exec([0xb7], [0x3e, 0x81], [0x17]).cpu; // OR A clears carry
    expect([rla.a, flag(rla, FLAG_C)]).toEqual([0x02, true]);
    const rra = exec([0x37], [0x3e, 0x02], [0x1f]).cpu; // carry rotates into bit 7
    expect([rra.a, flag(rra, FLAG_C)]).toEqual([0x81, false]);
  });

  // Patrik Rak (z80test): on a Zilog NMOS Z80, SCF and CCF set X/Y to
  // ((Q ^ F) | A) & &28, where Q is F if the previous instruction changed the
  // flags and 0 otherwise.
  const XY = 0x28;
  it.each<[string, number[][], number]>([
    ['after a flag change, from A only', [[0x3e, 0x00], [0xfe, 0x28], [0x37]], 0], // LD A,0 ; CP &28 ; SCF
    ['after a flag change, from A', [[0x3e, 0x28], [0xb7], [0x37]], XY], // LD A,&28 ; OR A ; SCF
    ['after a load, from F and A', [[0x3e, 0x28], [0xb7], [0x3e, 0x00], [0x37]], XY], // ... LD A,0 ; SCF
    ['after a load, CCF too', [[0x3e, 0x28], [0xb7], [0x3e, 0x00], [0x3f]], XY],
    ['after SCF, from A only', [[0x3e, 0x28], [0xb7], [0x3e, 0x00], [0x37], [0x37]], 0],
    ['after POP AF, from F and A', [[0x01, 0x28, 0x00], [0xc5], [0xf1], [0x37]], XY], // LD BC ; PUSH ; POP AF
    ['after EX AF,AF, from F and A', [[0x3e, 0x28], [0xb7], [0x3e, 0x00], [0x08], [0x08], [0x37]], XY],
    [
      'after a wasted prefix, from F and A',
      [
        [0x3e, 0x00],
        [0xfe, 0x28],
        [0xdd, 0x37],
      ],
      XY,
    ],
  ])('sets SCF/CCF X/Y %s', (_name, program, expected) => {
    expect(exec(...program).cpu.f & XY).toBe(expected);
  });

  it('complements A and manipulates the carry flag', () => {
    expect(exec([0x3e, 0x0f], [0x2f]).cpu.a).toBe(0xf0);
    expect(flag(exec([0xb7], [0x37]).cpu, FLAG_C)).toBe(true);
    const ccf = exec([0x37], [0x3f]).cpu;
    expect([flag(ccf, FLAG_C), flag(ccf, FLAG_H)]).toEqual([false, true]);
  });
});

describe('Z80 16-bit arithmetic', () => {
  it('adds to HL with half-carry from bit 11', () => {
    const { cpu } = exec([0x21, 0xff, 0x0f], [0x01, 0x01, 0x00], [0x09]);
    expect([cpu.hl, flag(cpu, FLAG_H), flag(cpu, FLAG_C)]).toEqual([0x1000, true, false]);
  });

  it('increments and decrements register pairs without flags', () => {
    const { cpu } = exec([0x01, 0xff, 0xff], [0xb7], [0x03], [0x1b]); // INC BC ; DEC DE
    expect([cpu.bc, cpu.de, flag(cpu, FLAG_Z)]).toEqual([0, 0xffff, false]);
  });

  it('sets overflow on ADC HL and SBC HL', () => {
    const adc = exec([0xb7], [0x21, 0xff, 0x7f], [0x01, 0x01, 0x00], [0xed, 0x4a]).cpu;
    expect([adc.hl, flag(adc, FLAG_PV), flag(adc, FLAG_S)]).toEqual([0x8000, true, true]);
    const sbc = exec([0xb7], [0x21, 0x00, 0x80], [0x01, 0x01, 0x00], [0xed, 0x42]).cpu;
    expect([sbc.hl, flag(sbc, FLAG_PV), flag(sbc, FLAG_N)]).toEqual([0x7fff, true, true]);
    const zero = exec([0xb7], [0x21, 0x01, 0x00], [0x01, 0x01, 0x00], [0xed, 0x42]).cpu;
    expect([zero.hl, flag(zero, FLAG_Z)]).toEqual([0, true]);
  });
});

describe('Z80 loads and exchanges', () => {
  it('moves data between registers and (HL)', () => {
    // LD HL,&2000 ; LD (HL),&5A ; LD B,(HL) ; LD C,B ; LD A,C ; LD (HL),A
    const { cpu } = exec([0x21, 0x00, 0x20], [0x36, 0x5a], [0x46], [0x48], [0x79]);
    expect([cpu.b, cpu.c, cpu.a]).toEqual([0x5a, 0x5a, 0x5a]);
  });

  it('loads A through BC, DE and absolute addresses', () => {
    const { cpu, mem } = exec(
      [0x3e, 0x11],
      [0x01, 0x00, 0x20],
      [0x02], // LD (BC),A
      [0x11, 0x01, 0x20],
      [0x12], // LD (DE),A
      [0x32, 0x02, 0x20], // LD (&2002),A
      [0x3e, 0x00],
      [0x0a], // LD A,(BC)
    );
    expect(Array.from(mem.subarray(0x2000, 0x2003))).toEqual([0x11, 0x11, 0x11]);
    expect(cpu.a).toBe(0x11);
  });

  it('reads A from an absolute address and through DE', () => {
    const m = machine([0x3a, 0x00, 0x20, 0x11, 0x01, 0x20, 0x1a]); // LD A,(&2000) ; LD DE,&2001 ; LD A,(DE)
    m.mem.set([0x12, 0x34], 0x2000);
    m.run(1);
    expect(m.cpu.a).toBe(0x12);
    m.run(2);
    expect(m.cpu.a).toBe(0x34);
  });

  it('stores and loads 16-bit registers in little-endian order', () => {
    // LD HL,&1234 ; LD (&2000),HL ; LD BC,(&2000) ; LD (&2002),SP ; LD DE,(&2002)
    const { cpu, mem } = exec(
      [0x21, 0x34, 0x12],
      [0x22, 0x00, 0x20],
      [0xed, 0x4b, 0x00, 0x20],
      [0xed, 0x73, 0x02, 0x20],
      [0xed, 0x5b, 0x02, 0x20],
      [0x2a, 0x02, 0x20],
    );
    expect([mem[0x2000], mem[0x2001]]).toEqual([0x34, 0x12]);
    expect([cpu.bc, cpu.de, cpu.hl]).toEqual([0x1234, 0x8000, 0x8000]);
  });

  it('pushes and pops, including AF', () => {
    const { cpu, mem } = exec([0x01, 0x34, 0x12], [0xc5], [0xd1], [0xf5], [0xe1]); // PUSH BC; POP DE; PUSH AF; POP HL
    expect(cpu.de).toBe(0x1234);
    expect(cpu.hl).toBe(cpu.af);
    expect([cpu.sp, mem[0x7fff], mem[0x7ffe]]).toEqual([0x8000, cpu.a, cpu.f]);
  });

  it('exchanges the main and alternate register sets', () => {
    // LD BC,&1111 ; EXX ; LD BC,&2222 ; EXX
    const exx = exec([0x01, 0x11, 0x11], [0xd9], [0x01, 0x22, 0x22], [0xd9]).cpu;
    expect([exx.bc, exx.b_, exx.c_]).toEqual([0x1111, 0x22, 0x22]);
    const af = exec([0x3e, 0x12], [0x08], [0x3e, 0x34], [0x08]).cpu; // EX AF,AF'
    expect([af.a, af.a_]).toEqual([0x12, 0x34]);
    const dehl = exec([0x21, 0x34, 0x12], [0x11, 0x78, 0x56], [0xeb]).cpu;
    expect([dehl.hl, dehl.de]).toEqual([0x5678, 0x1234]);
  });

  it('exchanges HL with the top of the stack', () => {
    const { cpu, mem } = exec([0x21, 0x34, 0x12], [0xe5], [0x21, 0x78, 0x56], [0xe3]);
    expect(cpu.hl).toBe(0x1234);
    expect([mem[0x7ffe], mem[0x7fff]]).toEqual([0x78, 0x56]);
  });

  it('copies HL to SP', () => {
    expect(exec([0x21, 0x00, 0x40], [0xf9]).cpu.sp).toBe(0x4000);
  });
});

describe('Z80 control flow', () => {
  it('jumps relative, forwards and backwards', () => {
    expect(exec([0x18, 0x02]).cpu.pc).toBe(4);
    const back = machine([0x00, 0x18, 0xfd]); // NOP ; JR -3
    back.run(2);
    expect(back.cpu.pc).toBe(0);
  });

  it('takes conditional relative jumps only when the condition holds', () => {
    expect(exec([0xaf], [0x20, 0x02]).cpu.pc).toBe(3); // XOR A ; JR NZ
    expect(exec([0xaf], [0x28, 0x02]).cpu.pc).toBe(5); // JR Z
    expect(exec([0xb7], [0x38, 0x02]).cpu.pc).toBe(3); // OR A ; JR C
    expect(exec([0xb7], [0x30, 0x02]).cpu.pc).toBe(5); // JR NC
  });

  it('loops with DJNZ', () => {
    const m = machine([0x06, 0x03, 0xaf, 0x3c, 0x10, 0xfd]); // LD B,3 ; XOR A ; loop: INC A ; DJNZ loop
    m.run(2 + 3 * 2);
    expect([m.cpu.a, m.cpu.b, m.cpu.pc]).toEqual([3, 0, 6]);
  });

  it('jumps absolutely, conditionally and through HL', () => {
    expect(exec([0xc3, 0x00, 0x10]).cpu.pc).toBe(0x1000);
    expect(exec([0xaf], [0xc2, 0x00, 0x10]).cpu.pc).toBe(4); // JP NZ not taken
    expect(exec([0xaf], [0xca, 0x00, 0x10]).cpu.pc).toBe(0x1000); // JP Z
    expect(exec([0xaf], [0xf2, 0x00, 0x10]).cpu.pc).toBe(0x1000); // JP P
    expect(exec([0xaf], [0xea, 0x00, 0x10]).cpu.pc).toBe(0x1000); // JP PE (parity even)
    expect(exec([0x21, 0x00, 0x30], [0xe9]).cpu.pc).toBe(0x3000);
  });

  it('calls and returns', () => {
    const m = machine([0xcd, 0x10, 0x00, 0x76]);
    m.mem.set([0x3e, 0x42, 0xc9], 0x10); // LD A,&42 ; RET
    m.run(4);
    expect([m.cpu.a, m.cpu.halted, m.cpu.sp]).toEqual([0x42, true, 0x8000]);
  });

  it('calls and returns conditionally', () => {
    const m = machine([0xaf, 0xc4, 0x00, 0x10, 0xcc, 0x10, 0x00, 0x76]); // XOR A ; CALL NZ ; CALL Z,&10
    m.mem.set([0xc0, 0xc8], 0x10); // RET NZ ; RET Z
    m.run(3);
    expect(m.cpu.pc).toBe(0x10);
    m.run(1);
    expect(m.cpu.pc).toBe(0x11); // RET NZ not taken
    m.run(1);
    expect([m.cpu.pc, m.cpu.sp]).toEqual([7, 0x8000]);
  });

  it('restarts to a fixed vector', () => {
    const { cpu, mem } = exec([0x00], [0xef]); // RST &28
    expect([cpu.pc, mem[0x7ffe]]).toEqual([0x28, 2]);
  });

  it('stays halted until an interrupt', () => {
    const m = machine([0x76]);
    expect(m.run(3)).toBe(12);
    expect([m.cpu.halted, m.cpu.pc]).toEqual([true, 1]);
  });
});

describe('Z80 bit operations (CB prefix)', () => {
  it('shifts and rotates registers', () => {
    const sla = exec([0x06, 0x80], [0xcb, 0x20]).cpu;
    expect([sla.b, flag(sla, FLAG_C), flag(sla, FLAG_Z)]).toEqual([0, true, true]);
    expect(exec([0x06, 0x01], [0xcb, 0x30]).cpu.b).toBe(0x03); // SLL (undocumented)
    expect(exec([0x06, 0x81], [0xcb, 0x28]).cpu.b).toBe(0xc0); // SRA keeps the sign
    expect(exec([0x06, 0x81], [0xcb, 0x38]).cpu.b).toBe(0x40); // SRL
    expect(exec([0x06, 0x81], [0xcb, 0x00]).cpu.b).toBe(0x03); // RLC
    expect(exec([0x06, 0x81], [0xcb, 0x08]).cpu.b).toBe(0xc0); // RRC
    expect(exec([0x37], [0x06, 0x00], [0xcb, 0x10]).cpu.b).toBe(0x01); // RL takes the carry in
    expect(exec([0x37], [0x06, 0x00], [0xcb, 0x18]).cpu.b).toBe(0x80); // RR takes the carry in
  });

  it('tests, sets and resets bits', () => {
    const bit7 = exec([0x06, 0x80], [0xcb, 0x78]).cpu;
    expect([flag(bit7, FLAG_Z), flag(bit7, FLAG_S)]).toEqual([false, true]);
    expect(flag(exec([0x06, 0x80], [0xcb, 0x40]).cpu, FLAG_Z)).toBe(true);
    expect(exec([0x06, 0x80], [0xcb, 0xc0]).cpu.b).toBe(0x81);
    expect(exec([0x06, 0x81], [0xcb, 0xb8]).cpu.b).toBe(0x01);
  });

  it('operates on (HL)', () => {
    const setup = [
      [0x21, 0x00, 0x20],
      [0x36, 0x01],
    ];
    expect(exec(...setup, [0xcb, 0x06]).mem[0x2000]).toBe(0x02); // RLC (HL)
    expect(exec(...setup, [0xcb, 0xce]).mem[0x2000]).toBe(0x03); // SET 1,(HL)
    expect(exec(...setup, [0xcb, 0x86]).mem[0x2000]).toBe(0x00); // RES 0,(HL)
    expect(flag(exec(...setup, [0xcb, 0x46]).cpu, FLAG_Z)).toBe(false); // BIT 0,(HL)
  });
});

describe('Z80 index registers', () => {
  const LD_IX = [0xdd, 0x21, 0x00, 0x30];

  it('addresses memory with a signed displacement', () => {
    const { cpu, mem } = exec(LD_IX, [0xdd, 0x36, 0x05, 0x99], [0xdd, 0x7e, 0x05], [0xdd, 0x34, 0x05]);
    expect([cpu.a, mem[0x3005]]).toEqual([0x99, 0x9a]);
    expect(exec([0xfd, 0x21, 0x10, 0x30], [0xfd, 0x36, 0xff, 0x77]).mem[0x300f]).toBe(0x77);
  });

  it('keeps the real H and L when the operand is (IX+d)', () => {
    const m = machine([...LD_IX, 0x21, 0x34, 0x12, 0xdd, 0x74, 0x01, 0xdd, 0x6e, 0x01]);
    m.run(4); // LD (IX+1),H ; LD L,(IX+1)
    expect([m.mem[0x3001], m.cpu.hl, m.cpu.ix]).toEqual([0x12, 0x1212, 0x3000]);
  });

  it('exposes the undocumented half registers', () => {
    // LD IX,&1234 ; LD A,IXH ; LD IXL,&99 ; ADD A,IXL ; INC IXH
    const { cpu } = exec(
      [0xdd, 0x21, 0x34, 0x12],
      [0xdd, 0x7c],
      [0xdd, 0x2e, 0x99],
      [0xdd, 0x85],
      [0xdd, 0x24],
    );
    expect([cpu.a, cpu.ix]).toEqual([0xab, 0x1399]);
    const iy = exec([0xfd, 0x21, 0x34, 0x12], [0xfd, 0x26, 0x56], [0xfd, 0x2d], [0xfd, 0x7d]).cpu;
    expect([iy.iy, iy.a]).toEqual([0x5633, 0x33]);
  });

  it('does 16-bit work on IX in place of HL', () => {
    const { cpu, mem } = exec(
      LD_IX,
      [0x01, 0x01, 0x00],
      [0xdd, 0x09], // ADD IX,BC
      [0xdd, 0x23], // INC IX
      [0xdd, 0x22, 0x00, 0x20], // LD (&2000),IX
      [0xfd, 0x2a, 0x00, 0x20], // LD IY,(&2000)
      [0xdd, 0xe5], // PUSH IX
      [0xe1], // POP HL
      [0xdd, 0xf9], // LD SP,IX
    );
    expect([cpu.ix, cpu.iy, cpu.hl, cpu.sp]).toEqual([0x3002, 0x3002, 0x3002, 0x3002]);
    expect([mem[0x2000], mem[0x2001]]).toEqual([0x02, 0x30]);
  });

  it('jumps through IX and exchanges it with the stack', () => {
    expect(exec(LD_IX, [0xdd, 0xe9]).cpu.pc).toBe(0x3000);
    const { cpu, mem } = exec([0x01, 0x34, 0x12], [0xc5], LD_IX, [0xdd, 0xe3]); // EX (SP),IX
    expect([cpu.ix, mem[0x7ffe], mem[0x7fff]]).toEqual([0x1234, 0x00, 0x30]);
  });

  it('never applies the prefix to EX DE,HL', () => {
    const { cpu } = exec(LD_IX, [0x21, 0x34, 0x12], [0xdd, 0xeb]);
    expect([cpu.de, cpu.ix]).toEqual([0x1234, 0x3000]);
  });

  it('applies bit operations to (IX+d), copying the result to a register', () => {
    const setup = [LD_IX, [0xdd, 0x36, 0x02, 0x81]];
    const rlc = exec(...setup, [0xdd, 0xcb, 0x02, 0x06]);
    expect([rlc.mem[0x3002], flag(rlc.cpu, FLAG_C)]).toEqual([0x03, true]);
    const copied = exec(...setup, [0xdd, 0xcb, 0x02, 0x00]); // RLC (IX+2) -> B
    expect([copied.mem[0x3002], copied.cpu.b]).toEqual([0x03, 0x03]);
    expect(exec(...setup, [0xdd, 0xcb, 0x02, 0xce]).mem[0x3002]).toBe(0x83); // SET 1
    expect(exec(...setup, [0xdd, 0xcb, 0x02, 0x86]).mem[0x3002]).toBe(0x80); // RES 0
    expect(flag(exec(...setup, [0xdd, 0xcb, 0x02, 0x4e]).cpu, FLAG_Z)).toBe(true); // BIT 1
  });

  it('lets the last of several prefixes win', () => {
    const { cpu } = exec([0xdd, 0xfd, 0x21, 0x34, 0x12]);
    expect([cpu.iy, cpu.ix]).toEqual([0x1234, 0xffff]);
    expect(exec([0xfd, 0xdd, 0x21, 0x34, 0x12]).cpu.ix).toBe(0x1234);
  });

  it('runs any number of prefixes, 4 T-states and one R increment per extra prefix', () => {
    // A long chain used to recurse once per prefix and overflow the stack.
    const prefixes = 20000;
    const m = machine([...new Array<number>(prefixes - 1).fill(0xdd), 0xfd, 0x21, 0x34, 0x12]);
    expect(m.run(1)).toBe(14 + 4 * (prefixes - 1)); // LD IY,nn takes 14
    expect([m.cpu.iy, m.cpu.ix, m.cpu.pc]).toEqual([0x1234, 0xffff, prefixes + 3]);
    expect(m.cpu.r).toBe((prefixes + 1) & 0x7f);
  });

  it('ignores an index prefix in front of an ED instruction', () => {
    expect(exec([0x3e, 0x01], [0xdd, 0xed, 0x44]).cpu.a).toBe(0xff);
  });
});

describe('Z80 block instructions', () => {
  const pointers = (hl: number, de: number, bc: number): number[][] => [
    [0x21, hl & 0xff, hl >> 8],
    [0x11, de & 0xff, de >> 8],
    [0x01, bc & 0xff, bc >> 8],
  ];

  it('copies forwards with LDIR', () => {
    const m = machine([...pointers(0x1000, 0x2000, 4).flat(), 0xed, 0xb0]);
    m.mem.set([1, 2, 3, 4], 0x1000);
    m.run(3 + 4);
    expect(Array.from(m.mem.subarray(0x2000, 0x2004))).toEqual([1, 2, 3, 4]);
    expect([m.cpu.hl, m.cpu.de, m.cpu.bc, flag(m.cpu, FLAG_PV)]).toEqual([0x1004, 0x2004, 0, false]);
  });

  it('copies backwards with LDDR', () => {
    const m = machine([...pointers(0x1003, 0x2003, 4).flat(), 0xed, 0xb8]);
    m.mem.set([1, 2, 3, 4], 0x1000);
    m.run(3 + 4);
    expect(Array.from(m.mem.subarray(0x2000, 0x2004))).toEqual([1, 2, 3, 4]);
    expect(m.cpu.hl).toBe(0x0fff);
  });

  it('copies one byte with LDI and reports whether BC reached zero', () => {
    const m = machine([...pointers(0x1000, 0x2000, 2).flat(), 0xed, 0xa0, 0xed, 0xa8]);
    m.run(4);
    expect(flag(m.cpu, FLAG_PV)).toBe(true);
    m.run(1); // LDD
    expect([m.cpu.bc, flag(m.cpu, FLAG_PV), m.cpu.hl]).toEqual([0, false, 0x1000]);
  });

  it('searches with CPIR and stops on a match', () => {
    const m = machine([0x3e, 0x03, ...pointers(0x1000, 0, 4).flat(), 0xed, 0xb1]);
    m.mem.set([1, 2, 3, 4], 0x1000);
    m.run(4 + 3);
    expect([m.cpu.hl, m.cpu.bc, flag(m.cpu, FLAG_Z)]).toEqual([0x1003, 1, true]);
  });

  it('searches backwards with CPDR until BC runs out', () => {
    const m = machine([0x3e, 0x09, ...pointers(0x1003, 0, 4).flat(), 0xed, 0xb9]);
    m.mem.set([1, 2, 3, 4], 0x1000);
    m.run(4 + 4);
    expect([m.cpu.hl, m.cpu.bc, flag(m.cpu, FLAG_Z)]).toEqual([0x0fff, 0, false]);
  });

  it('compares one byte with CPI', () => {
    const m = machine([0x3e, 0x01, ...pointers(0x1000, 0, 1).flat(), 0xed, 0xa1]);
    m.mem[0x1000] = 1;
    m.run(5);
    expect([flag(m.cpu, FLAG_Z), flag(m.cpu, FLAG_PV), m.cpu.hl]).toEqual([true, false, 0x1001]);
  });

  // David Banks' block instruction research: while a block instruction
  // repeats, X/Y come from the high byte of PC (here &28: bits 5 and 3 set).
  const XY = 0x28;
  it('takes X/Y from PC while LDIR and CPIR repeat', () => {
    const ldir = machine([0x3e, 0x00, ...pointers(0x1000, 0x2000, 2).flat(), 0xed, 0xb0], 0x2800);
    ldir.run(5);
    expect([ldir.cpu.pc, ldir.cpu.f & XY]).toEqual([0x280b, XY]);
    ldir.run(1); // the last iteration keeps the flags of LDI (A + data = 0)
    expect(ldir.cpu.f & XY).toBe(0);
    const cpir = machine([0x3e, 0x09, ...pointers(0x1000, 0, 2).flat(), 0xed, 0xb1], 0x2800);
    cpir.run(5);
    expect([cpir.cpu.pc, cpir.cpu.f & XY]).toEqual([0x280b, XY]);
  });

  it.each<[string, number, number, number, number, number, number]>([
    // name, opcode, HL, B, data, expected H, expected P/V
    ['OTIR with a carry and data bit 7 set (B - 1)', 0xb3, 0x1000, 0x02, 0xff, 0, FLAG_PV],
    ['OTIR with a carry and data bit 7 clear (B + 1)', 0xb3, 0x1080, 0x10, 0x7f, FLAG_H, 0],
    ['OTIR without a carry', 0xb3, 0x1000, 0x04, 0xaa, 0, 0],
    ['INIR with a carry and data bit 7 set (B - 1)', 0xb2, 0x2000, 0x02, 0xff, 0, 0],
  ])('adjusts H and P/V while %s repeats', (_name, opcode, hl, b, data, h, pv) => {
    const m = machine([0x21, hl & 0xff, hl >> 8, 0x01, 0x34, b, 0xed, opcode], 0x2800);
    m.mem[hl] = data; // INIR reads &FF from the port instead
    m.run(3);
    expect(m.cpu.pc).toBe(0x2806);
    expect(m.cpu.f & (XY | FLAG_H | FLAG_PV)).toBe(XY | h | pv);
  });

  it('decrements B before OUTI puts it on the address bus', () => {
    // The CPC relies on this: the port number is in B.
    const { outputs } = exec([0x01, 0x00, 0x7f], [0x21, 0x00, 0x10], [0xed, 0xa3]);
    expect(outputs[0][0] >> 8).toBe(0x7e);
  });

  it('outputs a block with OTIR and OTDR', () => {
    const otir = machine([0x21, 0x00, 0x10, 0x01, 0x34, 0x02, 0xed, 0xb3]);
    otir.mem.set([0xaa, 0xbb], 0x1000);
    otir.run(2 + 2);
    expect(otir.outputs).toEqual([
      [0x0134, 0xaa],
      [0x0034, 0xbb],
    ]);
    expect([otir.cpu.b, otir.cpu.hl, flag(otir.cpu, FLAG_Z)]).toEqual([0, 0x1002, true]);
    const otdr = machine([0x21, 0x01, 0x10, 0x01, 0x34, 0x02, 0xed, 0xbb]);
    otdr.run(2 + 2);
    expect(otdr.cpu.hl).toBe(0x0fff);
  });

  it('inputs a block with INIR and INDR', () => {
    const inir = machine([0x21, 0x00, 0x20, 0x01, 0x34, 0x02, 0xed, 0xb2]);
    inir.run(2 + 2);
    expect(inir.inputs).toEqual([0x0234, 0x0134]);
    expect([inir.mem[0x2000], inir.mem[0x2001], inir.cpu.b]).toEqual([0xff, 0xff, 0]);
    const indr = machine([0x21, 0x01, 0x20, 0x01, 0x34, 0x02, 0xed, 0xba]);
    indr.run(2 + 2);
    expect([indr.mem[0x2000], indr.cpu.hl]).toEqual([0xff, 0x1fff]);
  });

  it('transfers a single byte with INI, IND and OUTD', () => {
    const m = machine([0x21, 0x00, 0x20, 0x01, 0x34, 0x03, 0xed, 0xa2, 0xed, 0xaa, 0xed, 0xab]);
    m.run(5);
    expect([m.cpu.b, m.cpu.hl, m.outputs.length]).toEqual([0, 0x1fff, 1]);
  });
});

describe('Z80 input/output', () => {
  it('uses A as the high byte of the port for OUT (n),A and IN A,(n)', () => {
    const { cpu, outputs, inputs } = exec([0x3e, 0x12], [0xd3, 0x34], [0xdb, 0x56]);
    expect(outputs).toEqual([[0x1234, 0x12]]);
    expect(inputs).toEqual([0x1256]);
    expect(cpu.a).toBe(0xff);
  });

  it('uses BC as the port for IN r,(C) and OUT (C),r', () => {
    const { cpu, outputs, inputs } = exec([0x01, 0x34, 0x12], [0xed, 0x50], [0xed, 0x41]); // IN D,(C) ; OUT (C),B
    expect(inputs).toEqual([0x1234]);
    expect(outputs).toEqual([[0x1234, 0x12]]);
    expect([cpu.d, flag(cpu, FLAG_S), flag(cpu, FLAG_PV)]).toEqual([0xff, true, true]);
  });

  it('supports the undocumented IN F,(C) and OUT (C),0', () => {
    const { cpu, outputs } = exec([0x01, 0x34, 0x12], [0xed, 0x70], [0xed, 0x71]);
    expect(outputs).toEqual([[0x1234, 0]]);
    expect([cpu.bc, cpu.hl, flag(cpu, FLAG_S)]).toEqual([0x1234, 0, true]);
  });
});

describe('Z80 special registers and BCD rotates', () => {
  it('transfers A to and from I, exposing IFF2 in P/V', () => {
    const m = machine([0x3e, 0x55, 0xed, 0x47, 0x3e, 0x00, 0xed, 0x57]); // LD I,A ; LD A,I
    m.cpu.iff2 = true;
    m.run(4);
    expect([m.cpu.i, m.cpu.a, flag(m.cpu, FLAG_PV)]).toEqual([0x55, 0x55, true]);
  });

  it('reads P/V as 0 when an interrupt is accepted right after LD A,I or LD A,R', () => {
    // NMOS Z80 (Zilog's manual, Sean Young): the IFF2 copy is lost.
    for (const op of [0x57, 0x5f]) {
      const m = machine([0xed, 0x56, 0xfb, 0xed, op, 0x00]); // IM 1 ; EI ; LD A,I or R ; NOP
      m.cpu.irq = true;
      m.run(3);
      expect(flag(m.cpu, FLAG_PV)).toBe(true);
      m.run(1);
      expect([m.cpu.pc, flag(m.cpu, FLAG_PV)]).toEqual([0x38, false]);
    }
  });

  it('keeps P/V when the interrupt comes one instruction after LD A,I', () => {
    const m = machine([0xed, 0x56, 0xed, 0x57, 0xfb, 0x00]); // IM 1 ; LD A,I ; EI ; NOP
    m.cpu.iff2 = true;
    m.cpu.irq = true;
    m.run(4); // the interrupt waits for the instruction after EI
    m.run(1);
    expect([m.cpu.pc, flag(m.cpu, FLAG_PV)]).toEqual([0x38, true]);
  });

  it('counts opcode fetches in R, preserving bit 7', () => {
    const { cpu } = exec([0x3e, 0x80], [0xed, 0x4f], [0xed, 0x5f]); // LD R,A ; LD A,R
    expect(cpu.a).toBe(0x82);
  });

  it('rotates BCD digits between A and (HL)', () => {
    const setup = [
      [0x21, 0x00, 0x20],
      [0x36, 0x34],
      [0x3e, 0x12],
    ];
    const rrd = exec(...setup, [0xed, 0x67]);
    expect([rrd.cpu.a, rrd.mem[0x2000]]).toEqual([0x14, 0x23]);
    const rld = exec(...setup, [0xed, 0x6f]);
    expect([rld.cpu.a, rld.mem[0x2000]]).toEqual([0x13, 0x42]);
  });

  it('treats undefined ED opcodes as a two-byte NOP', () => {
    const m = machine([0xed, 0x00, 0xed, 0x77, 0xed, 0xff]);
    expect(m.run(3)).toBe(24);
    expect(m.cpu.pc).toBe(6);
  });
});

describe('Z80 interrupts', () => {
  it('ignores interrupts while they are disabled', () => {
    const m = machine([0xf3, 0x00, 0x00]); // DI
    m.cpu.iff1 = true;
    m.run(1);
    m.cpu.irq = true;
    m.run(2);
    expect([m.cpu.pc, m.acks.count]).toEqual([3, 0]);
  });

  it('accepts an interrupt only after the instruction following EI', () => {
    const m = machine([0xed, 0x56, 0xfb, 0x00, 0x00]); // IM 1 ; EI ; NOP ; NOP
    m.cpu.irq = true;
    m.run(3);
    expect(m.cpu.pc).toBe(4);
    expect(m.run(1)).toBe(13);
    expect([m.cpu.pc, m.cpu.iff1, m.cpu.iff2, m.acks.count]).toEqual([0x38, false, false, 1]);
    expect([m.mem[0x7ffe], m.mem[0x7fff]]).toEqual([4, 0]);
  });

  it('wakes from HALT and returns after it', () => {
    const m = machine([0xed, 0x56, 0xfb, 0x76]); // IM 1 ; EI ; HALT
    m.run(4);
    expect(m.cpu.halted).toBe(true);
    m.cpu.irq = true;
    m.run(1);
    expect([m.cpu.halted, m.cpu.pc, m.mem[0x7ffe]]).toEqual([false, 0x38, 4]);
  });

  it('vectors through the I register in mode 2', () => {
    const m = machine([0xed, 0x5e, 0xfb, 0x00]); // IM 2 ; EI ; NOP
    m.cpu.i = 0x20;
    m.cpu.irqData = 0x10;
    m.mem.set([0x34, 0x12], 0x2010);
    m.run(3);
    m.cpu.irq = true;
    expect(m.run(1)).toBe(19);
    expect(m.cpu.pc).toBe(0x1234);
  });

  it('uses all eight bits of the bus byte for the mode 2 vector', () => {
    // The CPC's bus floats to &FF: the vector is read at I:&FF and (I+1):&00.
    for (const [data, at] of [
      [0xff, 0x20ff],
      [0x11, 0x2011],
    ]) {
      const m = machine([0xed, 0x5e, 0xfb, 0x00]); // IM 2 ; EI ; NOP
      m.cpu.i = 0x20;
      m.cpu.irqData = data;
      m.mem.set([0x34, 0x12], at);
      m.run(3);
      m.cpu.irq = true;
      m.run(1);
      expect(m.cpu.pc).toBe(0x1234);
    }
  });

  it('executes the RST placed on the bus in mode 0', () => {
    const m = machine([0xed, 0x46, 0xfb, 0x00]); // IM 0 ; EI ; NOP
    m.cpu.irqData = 0xd7; // RST &10
    m.run(3);
    m.cpu.irq = true;
    m.run(1);
    expect(m.cpu.pc).toBe(0x10);
  });

  it('restores IFF1 from IFF2 on RETN', () => {
    const m = machine([0xed, 0x45]);
    m.mem.set([0x00, 0x10], 0x8000);
    m.cpu.iff2 = true;
    expect(m.run(1)).toBe(14);
    expect([m.cpu.iff1, m.cpu.pc]).toEqual([true, 0x1000]);
  });

  it('clears the interrupt state on reset', () => {
    const m = machine([0xed, 0x5e, 0xfb, 0x76]);
    m.run(3);
    m.cpu.reset();
    expect([m.cpu.pc, m.cpu.im, m.cpu.iff1, m.cpu.halted]).toEqual([0, 0, false, false]);
  });
});

describe('Z80 timing', () => {
  // The CPU starts with all flags set: Z and C conditions are true.
  it.each<[string, number[], number]>([
    ['NOP', [0x00], 4],
    ['LD BC,nn', [0x01, 0x34, 0x12], 10],
    ['LD (BC),A', [0x02], 7],
    ['INC BC', [0x03], 6],
    ['INC B', [0x04], 4],
    ['LD B,n', [0x06, 0x00], 7],
    ['ADD HL,BC', [0x09], 11],
    ['JR d', [0x18, 0x00], 12],
    ['JR NZ,d (not taken)', [0x20, 0x00], 7],
    ['JR Z,d (taken)', [0x28, 0x00], 12],
    ['LD (nn),HL', [0x22, 0x00, 0x20], 16],
    ['LD (nn),A', [0x32, 0x00, 0x20], 13],
    ['INC (HL)', [0x34], 11],
    ['LD (HL),n', [0x36, 0x00], 10],
    ['LD B,C', [0x41], 4],
    ['LD B,(HL)', [0x46], 7],
    ['HALT', [0x76], 4],
    ['ADD A,(HL)', [0x86], 7],
    ['RET NZ (not taken)', [0xc0], 5],
    ['RET Z (taken)', [0xc8], 11],
    ['POP BC', [0xc1], 10],
    ['JP nn', [0xc3, 0x00, 0x10], 10],
    ['CALL NZ,nn (not taken)', [0xc4, 0x00, 0x10], 10],
    ['CALL Z,nn (taken)', [0xcc, 0x00, 0x10], 17],
    ['PUSH BC', [0xc5], 11],
    ['ADD A,n', [0xc6, 0x00], 7],
    ['RET', [0xc9], 10],
    ['CALL nn', [0xcd, 0x00, 0x10], 17],
    ['OUT (n),A', [0xd3, 0x00], 11],
    ['EX (SP),HL', [0xe3], 19],
    ['JP (HL)', [0xe9], 4],
    ['RST &28', [0xef], 11],
    ['LD SP,HL', [0xf9], 6],
    ['RLC B', [0xcb, 0x00], 8],
    ['RLC (HL)', [0xcb, 0x06], 15],
    ['BIT 0,(HL)', [0xcb, 0x46], 12],
    ['LD IX,nn', [0xdd, 0x21, 0x00, 0x30], 14],
    ['LD A,(IX+d)', [0xdd, 0x7e, 0x01], 19],
    ['INC (IX+d)', [0xdd, 0x34, 0x01], 23],
    ['LD (IX+d),n', [0xdd, 0x36, 0x01, 0x02], 19],
    ['EX (SP),IX', [0xdd, 0xe3], 23],
    ['BIT 0,(IX+d)', [0xdd, 0xcb, 0x01, 0x46], 20],
    ['RLC (IX+d)', [0xdd, 0xcb, 0x01, 0x06], 23],
    ['NOP after a wasted prefix', [0xdd, 0x00], 8],
    ['IN B,(C)', [0xed, 0x40], 12],
    ['SBC HL,BC', [0xed, 0x42], 15],
    ['LD (nn),BC', [0xed, 0x43, 0x00, 0x20], 20],
    ['NEG', [0xed, 0x44], 8],
    ['IM 0', [0xed, 0x46], 8],
    ['LD A,I', [0xed, 0x57], 9],
    ['RRD', [0xed, 0x67], 18],
    ['INI', [0xed, 0xa2], 16],
  ])('%s takes %j -> %i T-states', (_name, bytes, expected) => {
    expect(machine(bytes).run(1)).toBe(expected);
  });

  it('charges 21 T-states per repeated block iteration and 16 for the last', () => {
    const m = machine([0x01, 0x02, 0x00, 0xed, 0xb0]); // LD BC,2 ; LDIR
    m.run(1);
    expect([m.run(1), m.run(1)]).toEqual([21, 16]);
  });

  it('charges DJNZ 13 T-states when it loops and 8 when it falls through', () => {
    const m = machine([0x06, 0x02, 0x10, 0xfe]); // LD B,2 ; DJNZ self
    m.run(1);
    expect([m.run(1), m.run(1)]).toEqual([13, 8]);
  });
});
