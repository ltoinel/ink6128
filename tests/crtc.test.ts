import { beforeEach, describe, expect, it } from 'vitest';
import { Crtc, CRTC_TYPES, DEFAULT_CRTC_TYPE, parseCrtcType, type CrtcType } from '../src/cpc/crtc';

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

  it('selects register 0 again on reset', () => {
    crtc.selectRegister(12);
    crtc.reset();
    expect(crtc.selectedRegister).toBe(0);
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

describe('Crtc types', () => {
  let sync: SyncCounter;
  let crtc: Crtc;

  const make = (type: CrtcType): Crtc => {
    sync = new SyncCounter();
    crtc = new Crtc(sync, type);
    return crtc;
  };
  const clock = (count: number): void => {
    for (let i = 0; i < count; i++) crtc.clock();
  };
  const setRegister = (register: number, value: number): void => {
    crtc.selectRegister(register);
    crtc.writeRegister(value);
  };
  const readRegister = (register: number): number => {
    crtc.selectRegister(register);
    return crtc.readRegister();
  };
  const measure = (signal: () => boolean, clocks: number): number => {
    let total = 0;
    for (let i = 0; i < clocks; i++) {
      if (signal()) total++;
      crtc.clock();
    }
    return total;
  };
  /** Columns of the current line during which the display is enabled. */
  const displayedColumns = (): number[] => {
    const columns: number[] = [];
    for (let column = 0; column < CHARS_PER_LINE; column++) {
      if (crtc.displayEnabled) columns.push(column);
      crtc.clock();
    }
    return columns;
  };

  it('defaults to type 0 and parses the type from text', () => {
    expect(new Crtc(new SyncCounter()).type).toBe(DEFAULT_CRTC_TYPE);
    expect(DEFAULT_CRTC_TYPE).toBe(0);
    expect(CRTC_TYPES).toEqual([0, 1, 2, 3, 4]);
    expect(parseCrtcType('1')).toBe(1);
    expect(parseCrtcType(' 4 ')).toBe(4);
    expect(parseCrtcType('5')).toBeUndefined();
    expect(parseCrtcType('one')).toBeUndefined();
    expect(parseCrtcType(null)).toBeUndefined();
    expect(parseCrtcType(undefined)).toBeUndefined();
  });

  it('reads back R12/R13 on types 0, 3 and 4 only', () => {
    for (const type of CRTC_TYPES) {
      make(type);
      setRegister(12, 0x2a);
      setRegister(13, 0x55);
      setRegister(14, 0x12);
      setRegister(15, 0x34);
      const startReadable = type === 0 || type === 3 || type === 4;
      expect([readRegister(12), readRegister(13)]).toEqual(startReadable ? [0x2a, 0x55] : [0, 0]);
      expect([readRegister(14), readRegister(15)]).toEqual([0x12, 0x34]);
      expect(readRegister(7)).toBe(0);
    }
  });

  it('has a status register on type 1, with bit 5 set in the vertical border', () => {
    make(1);
    expect(crtc.readStatus()).toBe(0);
    clock(200 * CHARS_PER_LINE); // row 25: below the 25 displayed rows
    expect(crtc.readStatus()).toBe(0x20);
    clock((LINES_PER_FRAME - 200) * CHARS_PER_LINE); // next frame
    expect(crtc.readStatus()).toBe(0);
  });

  it('leaves &BExx floating on types 0 and 2, and mirrors &BFxx on types 3 and 4', () => {
    for (const type of [0, 2] as const) expect(make(type).readStatus()).toBe(0xff);
    for (const type of [3, 4] as const) {
      make(type);
      setRegister(12, 0x2a);
      expect(crtc.readStatus()).toBe(0x2a);
    }
  });

  it('produces no HSYNC for a width of 0 on types 0 and 1, 16 characters on the others', () => {
    for (const type of CRTC_TYPES) {
      make(type);
      setRegister(3, 0x80);
      const width = measure(() => crtc.hsync, CHARS_PER_LINE);
      expect(width).toBe(type <= 1 ? 0 : 16);
    }
  });

  it('takes the VSYNC height from R3 on types 0, 3 and 4, and makes it 16 lines on types 1 and 2', () => {
    for (const type of CRTC_TYPES) {
      make(type);
      setRegister(3, 0x8e);
      const lines = measure(() => crtc.vsync, FRAME) / CHARS_PER_LINE;
      expect(lines).toBe(type === 1 || type === 2 ? 16 : 8);
    }
  });

  it('delays the display enable by the R8 skew on type 0, without moving MA', () => {
    make(0);
    expect(displayedColumns()).toEqual(Array.from({ length: 40 }, (_, i) => i));
    setRegister(8, 0x10);
    expect(displayedColumns()).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
    setRegister(8, 0x20);
    expect(displayedColumns()).toEqual(Array.from({ length: 40 }, (_, i) => i + 2));
    clock(1);
    expect(crtc.ma & 0xff).toBe(0x01); // MA itself is not delayed
  });

  it('turns the display off with an R8 skew of 3 on type 0 only', () => {
    make(0);
    setRegister(8, 0x30);
    expect(measure(() => crtc.displayEnabled, FRAME)).toBe(0);
    for (const type of [1, 2, 3, 4] as const) {
      make(type);
      setRegister(8, 0x30);
      expect(measure(() => crtc.displayEnabled, FRAME)).toBe(40 * 200);
    }
  });

  it('shows the border at once when R6 is set to 0 on type 1', () => {
    make(1);
    clock(5 * 8 * CHARS_PER_LINE); // start of row 5
    expect(crtc.displayEnabled).toBe(true);
    setRegister(6, 0);
    expect(crtc.displayEnabled).toBe(false);
    expect(crtc.readStatus()).toBe(0x20);
  });

  it('keeps the display until the end of the frame when R6 drops below the current row', () => {
    for (const type of [0, 2, 3, 4] as const) {
      make(type);
      clock(5 * 8 * CHARS_PER_LINE); // start of row 5
      setRegister(6, 0);
      expect(crtc.displayEnabled).toBe(true);
      // The row counter never meets R6 again in this frame: rows 5 to 38 (R4) are
      // all displayed, then R6 = 0 hides the whole next frame.
      expect(measure(() => crtc.displayEnabled, FRAME - 5 * 8 * CHARS_PER_LINE)).toBe(34 * 8 * 40);
      expect(measure(() => crtc.displayEnabled, FRAME)).toBe(0);
    }
  });

  it('shows the display beyond R4 when R6 is larger than the frame', () => {
    make(0);
    setRegister(6, 50);
    expect(measure(() => crtc.displayEnabled, FRAME)).toBe(39 * 8 * 40);
  });

  it('reloads R12/R13 at every line of the first row on type 1', () => {
    make(1);
    clock(10);
    setRegister(12, 0x20);
    setRegister(13, 0x00);
    expect(crtc.ma).toBe(0x3000 + 10); // the current line keeps its address
    clock(CHARS_PER_LINE - 10);
    expect([crtc.ma, crtc.ra]).toEqual([0x2000, 1]);
  });

  it('only latches R12/R13 at the start of the frame on types 0, 2, 3 and 4', () => {
    for (const type of [0, 2, 3, 4] as const) {
      make(type);
      clock(10);
      setRegister(12, 0x20);
      setRegister(13, 0x00);
      clock(CHARS_PER_LINE - 10);
      expect([crtc.ma, crtc.ra]).toEqual([0x3000, 1]);
      clock(FRAME - CHARS_PER_LINE);
      expect(crtc.ma).toBe(0x2000);
    }
  });

  it('ignores R12/R13 changes after the first row on type 1 until the next frame', () => {
    make(1);
    clock(8 * CHARS_PER_LINE); // row 1
    setRegister(12, 0x20);
    setRegister(13, 0x00);
    clock(CHARS_PER_LINE);
    expect(crtc.ma).toBe(0x3000 + 40);
    clock(FRAME - 9 * CHARS_PER_LINE);
    expect(crtc.ma).toBe(0x2000);
  });
});
