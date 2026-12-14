import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Cpc, CPU_CLOCK } from '../src/cpc/cpc';
import { CpcKey } from '../src/cpc/keyboard';

const BANK = 0x4000;
const T_STATES_PER_FRAME = 64 * 312 * 4;

// I/O ports as the firmware addresses them.
const GATE_ARRAY = 0x7f00;
const CRTC_SELECT = 0xbc00;
const CRTC_WRITE = 0xbd00;
const CRTC_STATUS = 0xbe00;
const CRTC_READ = 0xbf00;
const ROM_SELECT = 0xdf00;
const PPI_PORT_B = 0xf500;
const PPI_PORT_C = 0xf600;
const UNMAPPED = 0xffff;

/** A 32K "system ROM" holding a small program instead of the firmware. */
function systemRom(program: number[] = [], interruptHandler: number[] = []): Uint8Array {
  const image = new Uint8Array(2 * BANK);
  image.set(program, 0);
  image.set(interruptHandler, 0x38);
  image.fill(0xbb, BANK);
  return image;
}

describe('Cpc bus decoding', () => {
  let cpc: Cpc;

  beforeEach(() => {
    cpc = new Cpc({ system: systemRom(), upper: { 7: new Uint8Array(BANK).fill(0x77) } });
  });

  it('routes &7Fxx to the Gate Array', () => {
    cpc.ioWrite(GATE_ARRAY, 0x02);
    cpc.ioWrite(GATE_ARRAY, 0x4b);
    expect(cpc.gateArray.inks[2]).toBe(0x0b);
  });

  it('routes Gate Array function 3 to the RAM banking', () => {
    cpc.ioWrite(GATE_ARRAY, 0xc4);
    cpc.write(0x4000, 0x99);
    expect(cpc.memory.ram[4 * BANK]).toBe(0x99);
  });

  it('pages ROMs through the Gate Array', () => {
    expect(cpc.read(0xc000)).toBe(0xbb);
    cpc.ioWrite(GATE_ARRAY, 0x8d); // both ROMs out, mode 1
    expect(cpc.read(0xc000)).toBe(0x00);
  });

  it('routes &BCxx / &BDxx / &BFxx to the CRTC', () => {
    cpc.ioWrite(CRTC_SELECT, 13);
    cpc.ioWrite(CRTC_WRITE, 0x42);
    expect(cpc.crtc.regs[13]).toBe(0x42);
    expect(cpc.ioRead(CRTC_READ)).toBe(0x42);
  });

  it('fits a type 0 CRTC by default, without a status register at &BExx', () => {
    expect(cpc.crtc.type).toBe(0);
    expect(cpc.ioRead(CRTC_STATUS)).toBe(0xff);
    expect(cpc.ioRead(CRTC_SELECT)).toBe(0xff); // &BCxx and &BDxx are write-only
  });

  it('fits the CRTC type given in the options', () => {
    const type1 = new Cpc({ system: systemRom() }, { crtcType: 1 });
    expect(type1.crtc.type).toBe(1);
    type1.ioWrite(CRTC_SELECT, 12);
    type1.ioWrite(CRTC_WRITE, 0x20);
    expect(type1.ioRead(CRTC_READ)).toBe(0); // R12 is write-only on type 1
    expect(type1.ioRead(CRTC_STATUS)).toBe(0); // status: not in the vertical border
  });

  it('routes &DFxx to the upper ROM selection', () => {
    cpc.ioWrite(ROM_SELECT, 7);
    expect(cpc.read(0xc000)).toBe(0x77);
  });

  it('routes &F4xx-&F7xx to the PPI', () => {
    expect(cpc.ioRead(PPI_PORT_B) & 0xfe).toBe(0x5e);
    cpc.ioWrite(PPI_PORT_C, 0x05);
    expect(cpc.ioRead(PPI_PORT_C)).toBe(0x05);
  });

  it('reads a floating bus from unmapped ports', () => {
    expect(cpc.ioRead(UNMAPPED)).toBe(0xff);
  });

  it('does not let a Gate Array write leak into other devices', () => {
    cpc.ioWrite(GATE_ARRAY, 0x8d);
    expect(cpc.crtc.regs[0]).toBe(63);
    expect(cpc.ioRead(PPI_PORT_C)).toBe(0);
  });
});

describe('Cpc timing', () => {
  // LD SP,&C000 ; IM 1 ; LD A,0 ; EI ; HALT ; JR -3 (back to HALT)
  const program = [0x31, 0x00, 0xc0, 0xed, 0x56, 0x3e, 0x00, 0xfb, 0x76, 0x18, 0xfd];
  // INC A ; EI ; RET
  const handler = [0x3c, 0xfb, 0xc9];

  it('delivers six Gate Array interrupts per 50 Hz frame', () => {
    const cpc = new Cpc({ system: systemRom(program, handler) });
    cpc.run(10 * T_STATES_PER_FRAME);
    expect(cpc.frameCount).toBe(10);
    expect(Math.abs(cpc.cpu.a - 60)).toBeLessThanOrEqual(1);
  });

  it('runs 50 frames per second of CPU time', () => {
    const cpc = new Cpc({ system: systemRom(program, handler) });
    let frames = 0;
    cpc.onFrame = () => frames++;
    cpc.run(CPU_CLOCK);
    expect(frames).toBe(50);
  });

  it('carries the overrun of one run() call over to the next', () => {
    const cpc = new Cpc({ system: systemRom([0x00, 0x00, 0x00]) }); // NOPs: 4 T-states each
    cpc.run(1);
    expect(cpc.cpu.pc).toBe(1);
    cpc.run(3); // already paid for by the first NOP
    expect(cpc.cpu.pc).toBe(1);
    cpc.run(1);
    expect(cpc.cpu.pc).toBe(2);
  });

  it('stretches instructions to whole microseconds', () => {
    // LD BC,nn takes 10 T-states on a plain Z80, 12 (3 µs) on a CPC.
    const cpc = new Cpc({ system: systemRom([0x01, 0x34, 0x12, 0x00]) });
    cpc.run(12);
    expect(cpc.cpu.pc).toBe(3);
    cpc.run(1);
    expect(cpc.cpu.pc).toBe(4);
  });

  it('reads PPI port B at the moment of the I/O cycle, not at the start of the instruction', () => {
    // LD BC,&F500 then IN A,(C): 4 µs on a CPC, its I/O read on the third microsecond.
    const cpc = new Cpc({ system: systemRom([0x01, 0x00, 0xf5, 0xed, 0x78]) });
    cpc.stepInstruction();
    let characters = 0;
    const clock = cpc.crtc.clock.bind(cpc.crtc);
    vi.spyOn(cpc.crtc, 'clock').mockImplementation(() => {
      characters++;
      clock();
    });
    let seenAtRead = -1;
    const read = cpc.ppi.read.bind(cpc.ppi);
    vi.spyOn(cpc.ppi, 'read').mockImplementation((register) => {
      seenAtRead = characters;
      return read(register);
    });
    expect(cpc.stepInstruction()).toBe(4);
    expect(seenAtRead).toBe(3);
    expect(characters).toBe(4);
  });

  it('returns to the power-on state on reset', () => {
    const cpc = new Cpc({ system: systemRom(program, handler) });
    cpc.keyboard.press(CpcKey.CursorUp);
    cpc.ioWrite(GATE_ARRAY, 0xc2);
    cpc.write(0x8000, 0x55);
    cpc.run(T_STATES_PER_FRAME);
    cpc.reset();
    expect(cpc.cpu.pc).toBe(0);
    expect(cpc.cpu.irq).toBe(false);
    expect(cpc.keyboard.read(0)).toBe(0xff);
    expect(cpc.memory.ram.every((byte) => byte === 0)).toBe(true);
    expect(cpc.read(0)).toBe(program[0]);
  });
});
