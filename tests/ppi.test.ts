import { beforeEach, describe, expect, it } from 'vitest';
import { CpcKey, KeyboardMatrix } from '../src/cpc/keyboard';
import { Ppi } from '../src/cpc/ppi';
import { Psg } from '../src/cpc/psg';

const PORT_A = 0;
const PORT_B = 1;
const PORT_C = 2;
const CONTROL = 3;

const PSG_INACTIVE = 0x00;
const PSG_READ = 0x40;
const PSG_WRITE = 0x80;
const PSG_LATCH = 0xc0;

const PORT_A_OUTPUT = 0x82;
const PORT_A_INPUT = 0x92;

describe('Ppi and Psg', () => {
  let keyboard: KeyboardMatrix;
  let psg: Psg;
  let ppi: Ppi;
  let vsync: boolean;

  /** Writes a PSG register the way the firmware does. */
  const writePsg = (register: number, value: number): void => {
    ppi.write(PORT_A, register);
    ppi.write(PORT_C, PSG_LATCH);
    ppi.write(PORT_C, PSG_INACTIVE);
    ppi.write(PORT_A, value);
    ppi.write(PORT_C, PSG_WRITE);
    ppi.write(PORT_C, PSG_INACTIVE);
  };

  /** Scans a keyboard line the way the firmware does. */
  const scanLine = (line: number): number => {
    ppi.write(CONTROL, PORT_A_OUTPUT);
    ppi.write(PORT_A, 14);
    ppi.write(PORT_C, PSG_LATCH);
    ppi.write(PORT_C, PSG_INACTIVE);
    ppi.write(CONTROL, PORT_A_INPUT);
    ppi.write(PORT_C, PSG_READ | line);
    const value = ppi.read(PORT_A);
    ppi.write(CONTROL, PORT_A_OUTPUT);
    return value;
  };

  beforeEach(() => {
    keyboard = new KeyboardMatrix();
    psg = new Psg(keyboard);
    vsync = false;
    ppi = new Ppi(psg, () => vsync);
  });

  it('writes PSG registers through ports A and C', () => {
    writePsg(7, 0x38);
    writePsg(8, 0x0f);
    expect([psg.regs[7], psg.regs[8]]).toEqual([0x38, 0x0f]);
  });

  it('reads PSG registers back when port A is an input', () => {
    writePsg(1, 0x05);
    ppi.write(PORT_A, 1);
    ppi.write(PORT_C, PSG_LATCH);
    ppi.write(CONTROL, PORT_A_INPUT);
    ppi.write(PORT_C, PSG_READ);
    expect(ppi.read(PORT_A)).toBe(0x05);
  });

  it('reads the keyboard matrix through PSG register 14', () => {
    expect(scanLine(8)).toBe(0xff);
    keyboard.press(CpcKey.A); // line 8, bit 5
    expect(scanLine(8)).toBe(0xff & ~(1 << 5));
    expect(scanLine(7)).toBe(0xff);
  });

  it('floats port A high when the PSG is not being read', () => {
    ppi.write(CONTROL, PORT_A_INPUT);
    ppi.write(PORT_C, PSG_INACTIVE);
    expect(ppi.read(PORT_A)).toBe(0xff);
  });

  it('reads back the port A latch when it is an output', () => {
    ppi.write(PORT_A, 0x5a);
    expect(ppi.read(PORT_A)).toBe(0x5a);
  });

  it('reports VSYNC and the machine configuration on port B', () => {
    expect(ppi.read(PORT_B)).toBe(0x5e); // Amstrad, 50 Hz, no expansion
    vsync = true;
    expect(ppi.read(PORT_B)).toBe(0x5f);
  });

  it('ignores writes to port B', () => {
    ppi.write(PORT_B, 0x00);
    expect(ppi.read(PORT_B)).toBe(0x5e);
  });

  it('sets and resets individual port C bits through the control register', () => {
    ppi.write(CONTROL, (4 << 1) | 1);
    expect(ppi.read(PORT_C)).toBe(0x10);
    ppi.write(CONTROL, (6 << 1) | 1);
    expect(ppi.read(PORT_C)).toBe(0x50);
    ppi.write(CONTROL, 4 << 1);
    expect(ppi.read(PORT_C)).toBe(0x40);
  });

  it('clears the output latches on a mode set', () => {
    ppi.write(PORT_A, 0xff);
    ppi.write(PORT_C, 0x3f);
    ppi.write(CONTROL, PORT_A_OUTPUT);
    expect([ppi.read(PORT_A), ppi.read(PORT_C)]).toEqual([0, 0]);
  });

  it('cannot read the control register', () => {
    expect(ppi.read(CONTROL)).toBe(0xff);
  });

  it('restores the power-on state on reset', () => {
    writePsg(7, 0x38);
    ppi.write(PORT_C, 0x15);
    ppi.reset();
    psg.reset();
    expect(ppi.read(PORT_C)).toBe(0);
    expect(psg.regs[7]).toBe(0);
  });
});
