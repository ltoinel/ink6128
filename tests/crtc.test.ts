import { beforeEach, describe, expect, it } from 'vitest';
import { Crtc } from '../src/cpc/crtc';

const CHARS_PER_LINE = 64;
const LINES_PER_FRAME = 312;
const FRAME = CHARS_PER_LINE * LINES_PER_FRAME;

class SyncCounter {
  hsyncs = 0;
  vsyncs = 0;
  hsyncEnds = 0;
  vsyncEnds = 0;
  hsyncStart(): void {
    this.hsyncs++;
  }
  hsyncEnd(): void {
    this.hsyncEnds++;
  }
  vsyncStart(): void {
    this.vsyncs++;
  }
  vsyncEnd(): void {
    this.vsyncEnds++;
  }
}

describe('Crtc', () => {
  let sync: SyncCounter;
  let crtc: Crtc;

  const clock = (count: number): void => {
    for (let i = 0; i < count; i++) crtc.clock();
  };
  const setRegister = (register: number, value: number): void => {
    crtc.selectRegister(register);
    crtc.writeRegister(value);
  };
  /** Counts the clocks during which a signal is true over a number of clocks. */
  const measure = (signal: () => boolean, clocks: number): number => {
    let total = 0;
    for (let i = 0; i < clocks; i++) {
      if (signal()) total++;
      crtc.clock();
    }
    return total;
  };

  beforeEach(() => {
    sync = new SyncCounter();
    crtc = new Crtc(sync);
  });

  it('produces a 312-line, 50 Hz frame with the firmware settings', () => {
    clock(2 * FRAME);
    expect(sync.hsyncs).toBe(2 * LINES_PER_FRAME);
    expect(sync.vsyncs).toBe(2);
  });

  it('enables the display for 40 x 200 characters per frame', () => {
    expect(measure(() => crtc.displayEnabled, FRAME)).toBe(40 * 200);
  });

  it('holds HSYNC for the width programmed in register 3', () => {
    expect(measure(() => crtc.hsync, CHARS_PER_LINE)).toBe(14);
    setRegister(3, 0x84);
    expect(measure(() => crtc.hsync, CHARS_PER_LINE)).toBe(4);
  });

  it('produces no HSYNC when its width is zero', () => {
    setRegister(3, 0x80);
    clock(FRAME);
    expect(sync.hsyncs).toBe(0);
  });

  it('holds VSYNC for the programmed number of lines, 16 when zero', () => {
    setRegister(3, 0x8e);
    expect(measure(() => crtc.vsync, FRAME)).toBe(8 * CHARS_PER_LINE);
    setRegister(3, 0x0e);
    expect(measure(() => crtc.vsync, FRAME)).toBe(16 * CHARS_PER_LINE);
    expect(sync.vsyncEnds).toBe(2);
  });

  it('addresses video memory from the display start, row by row', () => {
    expect(crtc.ma).toBe(0x3000);
    expect(crtc.ra).toBe(0);
    clock(1);
    expect(crtc.ma).toBe(0x3001);
    clock(CHARS_PER_LINE - 1);
    expect([crtc.ma, crtc.ra]).toEqual([0x3000, 1]); // same row, next raster line
    clock(7 * CHARS_PER_LINE);
    expect([crtc.ma, crtc.ra]).toEqual([0x3000 + 40, 0]); // next character row
  });

  it('latches a new display start address at the next frame', () => {
    setRegister(12, 0x20);
    setRegister(13, 0x10);
    expect(crtc.ma).toBe(0x3000);
    clock(FRAME);
    expect(crtc.ma).toBe(0x2010);
  });

  it('adds the vertical adjust lines of register 5 to the frame', () => {
    setRegister(5, 4);
    clock(FRAME); // settle: the first frame started before the change
    sync.hsyncs = 0;
    sync.vsyncs = 0;
    clock(10 * (FRAME + 4 * CHARS_PER_LINE));
    expect(sync.vsyncs).toBe(10);
    expect(sync.hsyncs).toBe(10 * (LINES_PER_FRAME + 4));
  });

  it('masks register values to their significant bits', () => {
    setRegister(4, 0xff);
    setRegister(9, 0xff);
    setRegister(12, 0xff);
    expect([crtc.regs[4], crtc.regs[9], crtc.regs[12]]).toEqual([0x7f, 0x1f, 0x3f]);
  });

  it('only reads back registers 12 to 17', () => {
    setRegister(1, 40);
    expect(crtc.readRegister()).toBe(0);
    setRegister(13, 0x42);
    expect(crtc.readRegister()).toBe(0x42);
    crtc.selectRegister(31);
    expect(crtc.readRegister()).toBe(0);
  });

  it('ignores writes to the read-only light pen registers', () => {
    setRegister(16, 0x12);
    expect(crtc.regs[16]).toBe(0);
  });

  it('restarts the frame on reset', () => {
    clock(1000);
    crtc.reset();
    expect([crtc.ma, crtc.ra, crtc.hsync, crtc.vsync]).toEqual([0x3000, 0, false, false]);
  });
});
