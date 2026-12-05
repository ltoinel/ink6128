import { beforeEach, describe, expect, it } from 'vitest';
import { Crtc } from '../src/cpc/crtc';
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

describe('GateArray timing driven by the CRTC', () => {
  const CHARS_PER_LINE = 64;
  const FRAME = CHARS_PER_LINE * 312;
  /** Firmware settings: HSYNC from character 46, 14 characters wide. */
  const HSYNC_END_COLUMN = 46 + 14;

  let host: Host;
  let gateArray: GateArray;
  let crtc: Crtc;
  /** Character clocks since power-on at which each interrupt was raised, and each VSYNC started. */
  let interrupts: number[];
  let vsyncs: number[];
  let now: number;

  beforeEach(() => {
    host = new Host();
    gateArray = new GateArray({
      setInterrupt: (asserted) => {
        if (asserted && !host.interrupt) interrupts.push(now);
        host.setInterrupt(asserted);
      },
      setRomEnabled: (lower, upper) => {
        host.setRomEnabled(lower, upper);
      },
    });
    crtc = new Crtc({
      hsyncStart: () => {
        gateArray.hsyncStart();
      },
      hsyncEnd: () => {
        gateArray.hsyncEnd();
      },
      vsyncStart: () => {
        vsyncs.push(now);
        gateArray.vsyncStart();
      },
      vsyncEnd: () => undefined,
    });
    interrupts = [];
    vsyncs = [];
    now = 0;
  });

  /** Runs the CRTC, the CPU acknowledging every interrupt at once. */
  const run = (clocks: number): void => {
    for (let i = 0; i < clocks; i++) {
      now++;
      crtc.clock();
      if (host.interrupt) gateArray.acknowledgeInterrupt();
    }
  };

  it('raises the interrupt on the very character where HSYNC ends', () => {
    run(52 * CHARS_PER_LINE);
    expect(interrupts).toHaveLength(1);
    // The 52nd HSYNC (line 51) ends at character 60 of its line.
    expect(interrupts[0]).toBe(51 * CHARS_PER_LINE + HSYNC_END_COLUMN);
  });

  it('settles on six interrupts per frame, the first two HSYNCs after VSYNC', () => {
    run(3 * FRAME);
    const vsync = vsyncs[1];
    const inFrame = interrupts.filter((t) => t >= vsync && t < vsync + FRAME);
    expect(inFrame).toHaveLength(6);
    // VSYNC starts at the beginning of a line: its first HSYNC ends on the same
    // line, the second (where the counter is reset) on the next one.
    expect(inFrame[0]).toBe(vsync + CHARS_PER_LINE + HSYNC_END_COLUMN);
    for (let i = 1; i < 6; i++) expect(inFrame[i] - inFrame[i - 1]).toBe(52 * CHARS_PER_LINE);
  });

  it('raises no interrupt at the VSYNC resync when the counter is below 32', () => {
    run(vsyncsUntil(1));
    // Without this, the counter would be at 32 at the resync (240 lines since power-on).
    gateArray.write(0x80 | 0x10 | 1); // R52 reset, just as VSYNC starts
    const resetAt = now;
    run(FRAME);
    const next = interrupts.filter((t) => t > resetAt);
    // The resync on the second HSYNC (line 1) finds the counter at 2 and clears it
    // silently: the next interrupt comes 52 HSYNCs later, on line 53.
    expect(next[0]).toBe(resetAt + 53 * CHARS_PER_LINE + HSYNC_END_COLUMN);
  });

  it('switches screen mode on the character where HSYNC starts', () => {
    run(10); // character 10 of the first line
    gateArray.write(0x80 | 2);
    const modes: number[] = [];
    for (let column = 10; column < CHARS_PER_LINE; column++) {
      modes.push(gateArray.mode);
      run(1);
    }
    // Characters 10 to 46 are still drawn in mode 1; HSYNC starts at character 46.
    expect(modes.indexOf(2) + 10).toBe(46);
    expect(modes.filter((m) => m === 1)).toHaveLength(36);
  });

  /** Clocks to run until the given number of VSYNCs have started. */
  function vsyncsUntil(count: number): number {
    let clocks = 0;
    const probe = new Crtc({ hsyncStart: noop, hsyncEnd: noop, vsyncStart: () => count--, vsyncEnd: noop });
    while (count > 0) {
      probe.clock();
      clocks++;
    }
    return clocks;
  }
});

function noop(): void {
  // Signals this test does not follow.
}
