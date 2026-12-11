import { beforeEach, describe, expect, it } from 'vitest';
import { Memory } from '../src/cpc/memory';

const BANK = 0x4000;

function rom(fill: number, size = BANK): Uint8Array {
  return new Uint8Array(size).fill(fill);
}

/** System ROM image: OS filled with 0xAA, BASIC with 0xBB. */
function systemRom(): Uint8Array {
  const image = new Uint8Array(2 * BANK);
  image.fill(0xaa, 0, BANK);
  image.fill(0xbb, BANK);
  return image;
}

describe('Memory', () => {
  let memory: Memory;

  beforeEach(() => {
    memory = new Memory({ system: systemRom(), upper: { 7: rom(0x77) } });
  });

  it('rejects a system ROM smaller than 32K', () => {
    expect(() => new Memory({ system: rom(0, BANK) })).toThrow(/32K/);
  });

  it('maps the OS ROM low and BASIC high after a reset', () => {
    expect(memory.read(0x0000)).toBe(0xaa);
    expect(memory.read(0x3fff)).toBe(0xaa);
    expect(memory.read(0x4000)).toBe(0x00);
    expect(memory.read(0xc000)).toBe(0xbb);
  });

  it('writes to the RAM underneath a ROM', () => {
    memory.write(0x0010, 0x12);
    memory.write(0xc010, 0x34);
    expect(memory.read(0x0010)).toBe(0xaa);
    memory.setRomEnabled(false, false);
    expect(memory.read(0x0010)).toBe(0x12);
    expect(memory.read(0xc010)).toBe(0x34);
  });

  it('pages the lower and upper ROMs independently', () => {
    memory.setRomEnabled(true, false);
    expect([memory.read(0), memory.read(0xc000)]).toEqual([0xaa, 0x00]);
    memory.setRomEnabled(false, true);
    expect([memory.read(0), memory.read(0xc000)]).toEqual([0x00, 0xbb]);
    expect([memory.readsRam(0x0100), memory.readsRam(0x4000), memory.readsRam(0xc000)]).toEqual([
      true,
      true,
      false,
    ]);
  });

  it('selects an expansion ROM, falling back to BASIC for an empty slot', () => {
    memory.selectUpperRom(7);
    expect(memory.read(0xc000)).toBe(0x77);
    memory.selectUpperRom(3);
    expect(memory.read(0xc000)).toBe(0xbb);
  });

  it.each([
    [0, [0, 1, 2, 3]],
    [1, [0, 1, 2, 7]],
    [2, [4, 5, 6, 7]],
    [3, [0, 3, 2, 7]],
    [4, [0, 4, 2, 3]],
    [5, [0, 5, 2, 3]],
    [6, [0, 6, 2, 3]],
    [7, [0, 7, 2, 3]],
  ])('maps RAM configuration %i to banks %j', (config, banks) => {
    memory.setRomEnabled(false, false);
    for (let bank = 0; bank < 8; bank++) memory.ram.fill(bank, bank * BANK, (bank + 1) * BANK);
    memory.selectRamConfig(config);
    expect([0, 1, 2, 3].map((slot) => memory.read(slot * BANK))).toEqual(banks);
  });

  it('writes through the banking to the selected bank', () => {
    memory.selectRamConfig(4);
    memory.write(0x4000, 0x99);
    expect(memory.ram[4 * BANK]).toBe(0x99);
    expect(memory.ram[1 * BANK]).toBe(0);
  });

  it('only uses the low three bits of the banking value', () => {
    memory.setRomEnabled(false, false);
    memory.ram[7 * BANK] = 0x55;
    memory.selectRamConfig(0xc1);
    expect(memory.read(0xc000)).toBe(0x55);
  });

  it('clears RAM and restores the default mapping on reset', () => {
    memory.selectRamConfig(2);
    memory.selectUpperRom(7);
    memory.setRomEnabled(false, false);
    memory.write(0x8000, 0x42);
    memory.reset();
    expect(memory.ram.every((byte) => byte === 0)).toBe(true);
    expect([memory.read(0), memory.read(0xc000)]).toEqual([0xaa, 0xbb]);
  });
});
