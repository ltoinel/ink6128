import { beforeEach, describe, expect, it } from 'vitest';
import { Cpc } from '../src/cpc/cpc';
import { loadSnapshot, saveSnapshot } from '../src/cpc/snapshot';

/** A fake system ROM: enough to build a machine, the CPU never runs it here. */
const machine = (): Cpc => new Cpc({ system: new Uint8Array(0x8000) });

describe('SNA snapshots', () => {
  let cpc: Cpc;

  beforeEach(() => {
    cpc = machine();
  });

  it('writes a version 3, 128K snapshot', () => {
    const sna = saveSnapshot(cpc);
    expect(String.fromCharCode(...sna.subarray(0, 8))).toBe('MV - SNA');
    expect(sna[0x10]).toBe(3);
    expect(sna[0x6b] | (sna[0x6c] << 8)).toBe(128);
    expect(sna[0x6d]).toBe(2);
    expect(sna.length).toBe(0x100 + 128 * 1024);
  });

  it('restores the CPU, the chips and the memory', () => {
    const { cpu } = cpc;
    Object.assign(cpu, { a: 1, f: 2, b: 3, c: 4, d: 5, e: 6, h: 7, l: 8, i: 9, r: 10, im: 2 });
    Object.assign(cpu, { a_: 11, f_: 12, b_: 13, h_: 14, ix: 0x1234, iy: 0x5678, sp: 0xbff0, pc: 0x4000 });
    cpu.iff1 = cpu.iff2 = true;
    cpc.memory.ram[0x4000] = 0xc9;
    cpc.memory.ram[0x1ffff] = 0x77;
    cpc.gateArray.write(0x10); // border
    cpc.gateArray.write(0x40 | 0x0b);
    cpc.gateArray.write(0x80 | 0x04 | 2); // mode 2, lower ROM off
    cpc.memory.selectRamConfig(0xc4);
    cpc.crtc.selectRegister(12);
    cpc.crtc.writeRegister(0x20);
    cpc.psg.writeRegister(7, 0x38);
    cpc.psg.control(3, 8); // select register 8
    cpc.ppi.write(3, 0x82);
    cpc.ppi.write(2, 0x46);

    const other = machine();
    loadSnapshot(other, saveSnapshot(cpc));
    expect(other.cpu).toMatchObject({ a: 1, f: 2, b: 3, c: 4, i: 9, r: 10, im: 2, ix: 0x1234, pc: 0x4000 });
    expect(other.cpu).toMatchObject({ a_: 11, f_: 12, b_: 13, h_: 14, sp: 0xbff0, iff1: true, iff2: true });
    expect(other.memory.ram[0x1ffff]).toBe(0x77);
    expect(other.gateArray.inks[16]).toBe(0x0b);
    expect(other.gateArray.mode).toBe(2);
    expect(other.gateArray.state.config & 0x0c).toBe(0x04);
    expect(other.memory.state.ramConfig).toBe(4);
    // RAM configuration 4 maps bank 4 (&10000) at &4000.
    expect(other.read(0x4000)).toBe(other.memory.ram[0x10000]);
    expect(other.crtc.regs[12]).toBe(0x20);
    expect(other.crtc.selectedRegister).toBe(12);
    expect(other.psg.regs[7]).toBe(0x38);
    expect(other.psg.selectedRegister).toBe(8);
    expect(other.ppi.state).toEqual({ portA: 0, portC: 0x46, control: 0x82 });
  });

  it('stays halted after loading a snapshot taken during a HALT', () => {
    cpc.memory.ram[0x4000] = 0x76; // HALT
    cpc.memory.selectRamConfig(0xc0);
    cpc.gateArray.write(0x80 | 0x0c); // both ROMs off
    cpc.cpu.pc = 0x4000;
    cpc.cpu.step();
    expect(cpc.cpu.halted).toBe(true);
    expect(cpc.cpu.pc).toBe(0x4001);
    const sna = saveSnapshot(cpc);
    expect(sna[0x23] | (sna[0x24] << 8)).toBe(0x4000);

    const other = machine();
    loadSnapshot(other, sna);
    other.cpu.step(); // the HALT runs again
    expect(other.cpu.halted).toBe(true);
    expect(other.cpu.pc).toBe(0x4001);
  });

  it('turns the cassette motor back on from port C', () => {
    cpc.ppi.write(3, 0x82);
    cpc.ppi.write(2, 0x10); // motor on
    const other = machine();
    loadSnapshot(other, saveSnapshot(cpc));
    expect(other.tape.motorOn).toBe(true);
  });

  it('reads a version 1 snapshot with 64K of memory', () => {
    const sna = saveSnapshot(cpc).slice(0, 0x100 + 0x10000);
    sna[0x10] = 1;
    sna[0x6b] = 64;
    sna[0x100 + 0x8000] = 0x55;
    sna[0xb3] = 40; // ignored before version 3
    loadSnapshot(cpc, sna);
    expect(cpc.memory.ram[0x8000]).toBe(0x55);
    expect(cpc.memory.ram[0x10000]).toBe(0);
  });

  it('expands the compressed memory chunks of version 3', () => {
    const header = saveSnapshot(cpc).slice(0, 0x100);
    header[0x6b] = header[0x6c] = 0; // no uncompressed dump
    // MEM0: 0x10 bytes of 0xAA, a literal 0xE5, then 0x01; the rest stays zero.
    const mem0 = Uint8Array.of(0xe5, 0x10, 0xaa, 0xe5, 0x00, 0x01);
    const mem1 = new Uint8Array(0x10000).fill(0x33); // stored uncompressed
    const chunk = (name: string, data: Uint8Array): Uint8Array => {
      const out = new Uint8Array(8 + data.length);
      out.set(Array.from(name, (c) => c.charCodeAt(0)));
      out[4] = data.length & 0xff;
      out[5] = (data.length >> 8) & 0xff;
      out[6] = data.length >> 16;
      out.set(data, 8);
      return out;
    };
    const parts = [header, chunk('MEM0', mem0), chunk('MEM1', mem1), chunk('SNDS', Uint8Array.of(1, 2))];
    const sna = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let offset = 0;
    for (const part of parts) {
      sna.set(part, offset);
      offset += part.length;
    }
    loadSnapshot(cpc, sna);
    expect(cpc.memory.ram[0x0f]).toBe(0xaa);
    expect(cpc.memory.ram[0x10]).toBe(0xe5);
    expect(cpc.memory.ram[0x11]).toBe(0x01);
    expect(cpc.memory.ram[0x12]).toBe(0);
    expect(cpc.memory.ram[0x1ffff]).toBe(0x33);
  });

  it('rejects files that are not snapshots', () => {
    expect(() => {
      loadSnapshot(cpc, new Uint8Array(300));
    }).toThrow(/Not a CPC snapshot/);
  });
});
