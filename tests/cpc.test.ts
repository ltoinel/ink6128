import { describe, expect, it } from 'vitest';
import { Cpc } from '../src/cpc/cpc';

describe('Debugging support', () => {
  /** A machine whose ROM holds the given program at 0. */
  const machine = (program: number[]): Cpc => {
    const system = new Uint8Array(0x8000);
    system.set(program);
    return new Cpc({ system });
  };
  // 0: INC A / 1: INC B / 2: JR 0
  const LOOP = [0x3c, 0x04, 0x18, 0xfc];

  it('stops on a breakpoint and resumes past it', () => {
    const cpc = machine(LOOP);
    cpc.breakpoints.add(0x0001);
    cpc.run(1000);
    expect(cpc.breakpointHit).toBe(1);
    expect(cpc.cpu.pc).toBe(1);
    expect(cpc.cpu.a).toBe(0x00); // INC A ran once (A was &FF)
    cpc.run(1000);
    expect(cpc.breakpointHit).toBe(1);
    expect(cpc.cpu.a).toBe(0x01); // one more loop
  });

  it('runs normally without breakpoints', () => {
    const cpc = machine(LOOP);
    cpc.run(1000);
    expect(cpc.breakpointHit).toBeUndefined();
  });

  it('steps one instruction at a time, also off a breakpoint', () => {
    const cpc = machine(LOOP);
    cpc.breakpoints.add(0x0000);
    expect(cpc.stepInstruction()).toBe(1);
    expect(cpc.cpu.pc).toBe(1);
    cpc.stepInstruction();
    expect(cpc.stepInstruction()).toBe(3); // JR: 12 T-states
    expect(cpc.cpu.pc).toBe(0);
    cpc.run(1000); // stops right away: the breakpoint was reached by stepping
    expect(cpc.breakpointHit).toBe(0);
    expect(cpc.cpu.b).toBe(1);
  });
});
