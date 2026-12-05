import { describe, expect, it } from 'vitest';
import { Cpc } from '../src/cpc/cpc';
import { Debugger, parseAddress } from '../src/cpc/debugger';

/** A machine running the given program from address 0 of its ROM. */
function machine(program: number[]): { cpc: Cpc; debug: Debugger } {
  const system = new Uint8Array(0x8000);
  system.set(program);
  const cpc = new Cpc({ system });
  return { cpc, debug: new Debugger(cpc) };
}

// 0000 LD SP,&C000 / 0003 CALL &0010 / 0006 LD B,2 / 0008 DJNZ &0008 / 000A JR &000A
// 0010 INC A / 0011 RET
const program = [
  0x31, 0x00, 0xc0, 0xcd, 0x10, 0x00, 0x06, 0x02, 0x10, 0xfe, 0x18, 0xfe, 0, 0, 0, 0, 0x3c, 0xc9,
];

describe('Debugger', () => {
  it('lists the registers, flags and interrupt state', () => {
    const { cpc, debug } = machine(program);
    cpc.cpu.bc = 0x1234;
    cpc.cpu.f = 0x41; // Z and C
    cpc.cpu.h_ = 0xab;
    cpc.cpu.l_ = 0xcd;
    const registers = debug.registers();
    expect(registers.find((r) => r.name === 'BC')?.value).toBe(0x1234);
    expect(registers.find((r) => r.name === "HL'")?.value).toBe(0xabcd);
    expect(registers.find((r) => r.name === 'R')?.digits).toBe(2);
    expect(
      debug
        .flags()
        .filter((f) => f.set)
        .map((f) => f.name),
    ).toEqual(['Z', 'C']);
    expect(debug.interruptState()).toBe('IM 0 · DI');
    cpc.cpu.halted = true;
    cpc.cpu.iff1 = true;
    expect(debug.interruptState()).toBe('IM 0 · EI · HALT');
  });

  it('disassembles around the PC', () => {
    const { cpc, debug } = machine(program);
    cpc.cpu.pc = 0x0006;
    const lines = debug.disassembly(4);
    expect(lines.map((l) => l.text)).toContain('LD B,&02');
    expect(lines[0].address).toBeLessThan(6);
    expect(lines.some((l) => l.address === 6)).toBe(true);
  });

  it('dumps memory with its printable characters', () => {
    const { cpc, debug } = machine(program);
    cpc.memory.ram.set([0x48, 0x49, 0x00], 0x4000);
    const [row] = debug.memory(0x4000, 1, 4);
    expect(row).toEqual({ address: 0x4000, bytes: [0x48, 0x49, 0, 0], text: 'HI..' });
    expect(debug.memory(0xfffe, 1, 4)[0].bytes).toHaveLength(4); // wraps around
  });

  it('reads the stack', () => {
    const { cpc, debug } = machine(program);
    cpc.cpu.sp = 0x8000;
    cpc.memory.ram.set([0x06, 0x00, 0x34, 0x12], 0x8000);
    expect(debug.stack(2)).toEqual([
      { address: 0x8000, value: 0x0006 },
      { address: 0x8002, value: 0x1234 },
    ]);
  });

  it('toggles breakpoints', () => {
    const { cpc, debug } = machine(program);
    expect(debug.toggleBreakpoint(0x10)).toBe(true);
    expect(debug.toggleBreakpoint(0x06)).toBe(true);
    expect(debug.breakpoints()).toEqual([0x06, 0x10]);
    expect(debug.toggleBreakpoint(0x10)).toBe(false);
    expect([...cpc.breakpoints]).toEqual([0x06]);
  });

  it('steps into and over a CALL', () => {
    const { cpc, debug } = machine(program);
    debug.stepInto(); // LD SP
    debug.stepInto(); // CALL
    expect(cpc.cpu.pc).toBe(0x10);
    debug.stepInto(); // INC A
    debug.stepInto(); // RET
    expect(cpc.cpu.pc).toBe(0x06);

    cpc.reset();
    debug.stepInto();
    expect(debug.stepOver()).toBe(true); // into the CALL: run to &0006
    expect(debug.breakpoints()).toEqual([]); // the temporary breakpoint is not listed
    cpc.run(1000);
    expect(cpc.breakpointHit).toBe(0x06);
    debug.stopped();
    expect(cpc.breakpoints.size).toBe(0);
    expect(cpc.cpu.a).toBe(0x00);
  });

  it('steps over ordinary instructions and a loop', () => {
    const { cpc, debug } = machine(program);
    cpc.cpu.pc = 0x06;
    expect(debug.stepOver()).toBe(false); // LD B,2
    expect(cpc.cpu.pc).toBe(0x08);
    expect(debug.stepOver()).toBe(true); // DJNZ loops once
    cpc.run(1000);
    expect(cpc.breakpointHit).toBe(0x0a);
    expect(cpc.cpu.b).toBe(0);
    debug.stopped();
    cpc.cpu.pc = 0x08;
    cpc.cpu.b = 1;
    expect(debug.stepOver()).toBe(false); // DJNZ falls through at once
    expect(cpc.breakpoints.size).toBe(0);
  });

  it('keeps a user breakpoint where step over stops', () => {
    const { cpc, debug } = machine(program);
    debug.stepInto();
    debug.toggleBreakpoint(0x06);
    debug.stepOver();
    cpc.run(1000);
    debug.stopped();
    expect(debug.breakpoints()).toEqual([0x06]);
  });

  it('turns a step over breakpoint into a user one when toggled', () => {
    const { debug } = machine(program);
    debug.stepInto();
    debug.stepOver();
    expect(debug.toggleBreakpoint(0x06)).toBe(true);
    debug.stopped();
    expect(debug.breakpoints()).toEqual([0x06]);
  });
});

describe('parseAddress', () => {
  it.each([
    ['&C000', 0xc000],
    ['$bb5a', 0xbb5a],
    ['#38', 0x38],
    ['0x4000', 0x4000],
    [' 170 ', 0x170],
    ['pc', 0x1234],
    ['G000', undefined],
    ['&12345', undefined],
    ['', undefined],
  ])('%s', (text, expected) => {
    expect(parseAddress(text, [{ name: 'PC', value: 0x1234, digits: 4 }])).toBe(expected);
  });
});
