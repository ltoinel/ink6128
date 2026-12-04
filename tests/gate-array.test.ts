import { beforeEach, describe, expect, it } from 'vitest';
import { BORDER_PEN, GateArray } from '../src/cpc/gate-array';

class Host {
  interrupt = false;
  rom = { lower: true, upper: true };
  setInterrupt(asserted: boolean): void {
    this.interrupt = asserted;
  }
  setRomEnabled(lower: boolean, upper: boolean): void {
    this.rom = { lower, upper };
  }
}

const SELECT_PEN = 0x00;
const SET_COLOUR = 0x40;
const MODE_AND_ROM = 0x80;

describe('GateArray', () => {
  let host: Host;
  let gateArray: GateArray;

  const lines = (count: number): void => {
    for (let i = 0; i < count; i++) gateArray.hsyncEnd();
  };

  beforeEach(() => {
    host = new Host();
    gateArray = new GateArray(host);
  });

  it('starts with every pen black, in mode 1, with both ROMs enabled', () => {
    expect(Array.from(gateArray.inks)).toEqual(new Array(17).fill(0x14));
    expect(gateArray.mode).toBe(1);
    expect(host.rom).toEqual({ lower: true, upper: true });
  });

  it('assigns a hardware colour to the selected pen', () => {
    gateArray.write(SELECT_PEN | 3);
    gateArray.write(SET_COLOUR | 0x0b);
    expect(gateArray.inks[3]).toBe(0x0b);
  });

  it('selects the border when bit 4 of the pen number is set', () => {
    gateArray.write(SELECT_PEN | 0x1f);
    gateArray.write(SET_COLOUR | 0x0c);
    expect(gateArray.inks[BORDER_PEN]).toBe(0x0c);
    expect(gateArray.inks[15]).toBe(0x14);
  });

  it('changes screen mode only at the next HSYNC', () => {
    gateArray.write(MODE_AND_ROM | 2);
    expect(gateArray.mode).toBe(1);
    gateArray.hsyncStart();
    expect(gateArray.mode).toBe(2);
  });

  it('pages ROMs out when bits 2 and 3 are set', () => {
    gateArray.write(MODE_AND_ROM | 0x04);
    expect(host.rom).toEqual({ lower: false, upper: true });
    gateArray.write(MODE_AND_ROM | 0x08);
    expect(host.rom).toEqual({ lower: true, upper: false });
  });

  it('ignores the RAM banking function, which the PAL decodes', () => {
    gateArray.write(0xc4);
    expect(gateArray.mode).toBe(1);
    expect(host.rom).toEqual({ lower: true, upper: true });
  });

  it('raises an interrupt every 52 scanlines', () => {
    lines(51);
    expect(host.interrupt).toBe(false);
    lines(1);
    expect(host.interrupt).toBe(true);
  });

  it('clears the interrupt and bit 5 of the counter on acknowledge', () => {
    lines(52);
    lines(40); // counter is now 40: bit 5 set
    gateArray.acknowledgeInterrupt();
    expect(host.interrupt).toBe(false);
    lines(52 - 8 - 1); // counter was reduced to 8
    expect(host.interrupt).toBe(false);
    lines(1);
    expect(host.interrupt).toBe(true);
  });

  it('resets the counter and the interrupt when bit 4 of the mode register is set', () => {
    lines(52);
    lines(30);
    gateArray.write(MODE_AND_ROM | 0x10 | 1);
    expect(host.interrupt).toBe(false);
    lines(51);
    expect(host.interrupt).toBe(false);
    lines(1);
    expect(host.interrupt).toBe(true);
  });

  it('resynchronises on the second HSYNC after VSYNC without a spurious interrupt', () => {
    lines(10);
    gateArray.vsyncStart();
    lines(2); // counter was 12 (< 32): reset silently
    expect(host.interrupt).toBe(false);
    lines(51);
    expect(host.interrupt).toBe(false);
    lines(1);
    expect(host.interrupt).toBe(true);
  });

  it('raises the pending interrupt on resync when the counter is past 32', () => {
    lines(40);
    gateArray.vsyncStart();
    lines(2);
    expect(host.interrupt).toBe(true);
  });

  it('restores the power-on state on reset', () => {
    gateArray.write(SET_COLOUR | 0x0b);
    gateArray.write(MODE_AND_ROM | 0x0c | 2);
    gateArray.hsyncStart();
    lines(52);
    gateArray.reset();
    expect(gateArray.inks[0]).toBe(0x14);
    expect(gateArray.mode).toBe(1);
    expect(host.interrupt).toBe(false);
    expect(host.rom).toEqual({ lower: true, upper: true });
  });
});
