import { describe, expect, it } from 'vitest';
import { Z80, FLAG_C, FLAG_Z, FLAG_PV, FLAG_H } from '../src/z80/z80';

function machine(program: number[]) {
  const mem = new Uint8Array(0x10000);
  mem.set(program);
  const io: Array<[number, number]> = [];
  const cpu = new Z80({
    read: (a) => mem[a],
    write: (a, v) => { mem[a] = v; },
    ioRead: () => 0xff,
    ioWrite: (p, v) => { io.push([p, v]); },
  });
  const run = (steps: number) => { for (let i = 0; i < steps; i++) cpu.step(); };
  return { cpu, mem, io, run };
}

describe('Z80', () => {
  it('adds with carry and sets flags', () => {
    const { cpu, run } = machine([0x3e, 0xff, 0xc6, 0x01]); // LD A,FF ; ADD A,1
    run(2);
    expect(cpu.a).toBe(0);
    expect(cpu.f & FLAG_Z).toBeTruthy();
    expect(cpu.f & FLAG_C).toBeTruthy();
    expect(cpu.f & FLAG_H).toBeTruthy();
  });

  it('detects signed overflow', () => {
    const { cpu, run } = machine([0x3e, 0x7f, 0xc6, 0x01]); // 127 + 1
    run(2);
    expect(cpu.a).toBe(0x80);
    expect(cpu.f & FLAG_PV).toBeTruthy();
  });

  it('adjusts BCD with DAA', () => {
    const { cpu, run } = machine([0x3e, 0x19, 0xc6, 0x28, 0x27]); // 19 + 28 = 47 (BCD)
    run(3);
    expect(cpu.a).toBe(0x47);
  });

  it('handles CALL / RET and the stack', () => {
    const { cpu, run } = machine([0x31, 0x00, 0x80, 0xcd, 0x10, 0x00, 0x76, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x3e, 0x42, 0xc9]);
    run(5);
    expect(cpu.a).toBe(0x42);
    expect(cpu.halted).toBe(true);
    expect(cpu.sp).toBe(0x8000);
  });

  it('copies memory with LDIR', () => {
    const { mem, run } = machine([0x21, 0x00, 0x10, 0x11, 0x00, 0x20, 0x01, 0x04, 0x00, 0xed, 0xb0]);
    mem.set([1, 2, 3, 4], 0x1000);
    run(3 + 4);
    expect(Array.from(mem.subarray(0x2000, 0x2004))).toEqual([1, 2, 3, 4]);
  });

  it('uses indexed addressing (IX+d)', () => {
    // LD IX,3000 ; LD (IX+5),99 ; LD A,(IX+5) ; INC (IX+5)
    const { cpu, mem, run } = machine([0xdd, 0x21, 0x00, 0x30, 0xdd, 0x36, 0x05, 0x99, 0xdd, 0x7e, 0x05, 0xdd, 0x34, 0x05]);
    run(4);
    expect(cpu.a).toBe(0x99);
    expect(mem[0x3005]).toBe(0x9a);
  });

  it('decrements B before OUTI puts it on the address bus', () => {
    const { io, run } = machine([0x01, 0x00, 0x7f, 0x21, 0x00, 0x10, 0xed, 0xa3]);
    run(3);
    expect(io[0][0] >> 8).toBe(0x7e);
  });

  it('services IM 1 interrupts', () => {
    const { cpu, run } = machine([0xed, 0x56, 0xfb, 0x00, 0x00]); // IM 1 ; EI ; NOP ; NOP
    cpu.sp = 0x8000;
    run(2);
    cpu.irq = true;
    run(2); // the instruction after EI executes before the interrupt is accepted
    expect(cpu.pc).toBe(0x38);
    expect(cpu.iff1).toBe(false);
  });
});
