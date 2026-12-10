import { describe, expect, it } from 'vitest';
import { allLevels, CODE_LENGTH, packCells, parseLevel, unpackCells } from '../disks/bloblins/assets/levels';
import { FIRST_HARD, FIRST_SOLID, mode0Byte, pixelPen } from '../disks/bloblins/assets/palette';
import { replayBytes, SOLUTIONS, type Move } from '../disks/bloblins/assets/solutions';
import { maskedShape } from '../disks/bloblins/assets/sprites';
import { pixelTable } from '../disks/bloblins/assets/terrain';
import { buildGame, build, lineTable, RUN_AT } from '../disks/bloblins/build';
import { CPU_CLOCK } from '../src/cpc/cpc';
import { CpcKey } from '../src/cpc/keyboard';
import { loadSnapshot, saveSnapshot } from '../src/cpc/snapshot';
import { parseDsk } from '../src/disk/dsk';
import { KeyboardInput } from '../src/input';
import { nodeCpc6128 } from '../scripts/roms';

const game = buildGame();
const symbol = (name: string): number => {
  const value = game.symbols.get(name.toUpperCase());
  if (value === undefined) throw new Error(`No symbol ${name}`);
  return value;
};

/** The game's title, once loaded from the disc: each test starts from a snapshot of it. */
let title: Uint8Array | undefined;
function bootBloblins(): ReturnType<typeof nodeCpc6128> {
  const cpc = nodeCpc6128();
  if (title) {
    loadSnapshot(cpc, title);
    return cpc;
  }
  cpc.insertDisk(parseDsk(build(game)));
  const input = new KeyboardInput(cpc.keyboard);
  cpc.onFrame = () => {
    input.tick();
  };
  cpc.run(2 * CPU_CLOCK);
  input.typeText('RUN"BLOBLINS\n');
  // the loader shows the title picture, then brings the game in
  for (let s = 0; s < 80 && cpc.memory.ram[symbol('frames')] < 25; s++) cpc.run(CPU_CLOCK);
  cpc.onFrame = () => undefined;
  title = saveSnapshot(cpc);
  return cpc;
}

const press = (cpc: ReturnType<typeof nodeCpc6128>, key: CpcKey): void => {
  cpc.keyboard.press(key);
  cpc.run(CPU_CLOCK / 10);
  cpc.keyboard.release(key);
  cpc.run(CPU_CLOCK / 2);
};

/** From the title: fire for the level's card, which builds the level, then fire to play it. */
const startLevel = (cpc: ReturnType<typeof nodeCpc6128>): void => {
  press(cpc, CpcKey.Space);
  cpc.run(2 * CPU_CLOCK);
  press(cpc, CpcKey.Space);
};

/** Plays level N (from 1) with the moves recorded, without drawing, until it ends; the result. */
function replay(level: number, moves: readonly Move[]): { saved: number; won: boolean; ticks: number } {
  const cpc = bootBloblins();
  const ram = cpc.memory.ram;
  ram[symbol('turbo')] = 1;
  ram[symbol('level')] = level - 1;
  ram[symbol('unlocked')] = level - 1;
  ram.set(replayBytes(moves), symbol('replay_buf'));
  press(cpc, CpcKey.Space);
  for (let s = 0; s < 200 && !ram[symbol('finished')]; s++) cpc.run(CPU_CLOCK);
  expect(ram[symbol('finished')]).toBe(1);
  return {
    saved: ram[symbol('saved')],
    won: ram[symbol('won')] === 1,
    ticks: ram[symbol('level_ticks')] | (ram[symbol('level_ticks') + 1] << 8),
  };
}

describe('Bloblins', () => {
  it('reads ten levels, each with its own code, from the easy to the hard', () => {
    const levels = allLevels();
    expect(levels).toHaveLength(10);
    expect(new Set(levels.map((l) => l.code)).size).toBe(10);
    for (const l of levels) {
      expect(l.code).toMatch(new RegExp(`^[A-Z]{${CODE_LENGTH}}$`));
      expect(l.need).toBeLessThanOrEqual(l.blobs);
      expect(unpackCells(packCells(l.cells))).toEqual(l.cells);
    }
    // the first levels give one role; the last ones need several
    const roles = (i: number): number => Object.values(levels[i].stock).filter((n) => n > 0).length;
    expect(roles(0)).toBe(1);
    expect(roles(9)).toBeGreaterThanOrEqual(3);
    expect(SOLUTIONS).toHaveLength(10);
  });

  it('refuses a map without a jar, or a pot in the air', () => {
    const header =
      'name: X\ncode: ABCDE\nblobs: 5\nneed: 3\nminutes: 2\nrate: 50\ndir: right\nroles: melter 1\n----\n';
    const air = Array.from({ length: 40 }, () => '.'.repeat(40));
    expect(() => parseLevel(header + air.join('\n'))).toThrow(/jar/);
    const map = [...air];
    map[10] = '....J' + '.'.repeat(35);
    map[20] = '....P' + '.'.repeat(35);
    expect(() => parseLevel(header + map.join('\n'))).toThrow(/ground/);
  });

  it('tells the ground from the air by the pens of its pixels', () => {
    const solid = pixelTable((pen) => pen >= FIRST_SOLID);
    const hard = pixelTable((pen) => pen >= FIRST_HARD);
    for (let left = 0; left < 16; left++) {
      const byte = mode0Byte(left, 0);
      expect(pixelPen(byte, 0)).toBe(left);
      expect(solid[byte] & 0xaa ? 1 : 0).toBe(left >= FIRST_SOLID ? 1 : 0);
      expect(hard[byte] & 0xaa ? 1 : 0).toBe(left >= FIRST_HARD ? 1 : 0);
    }
  });

  it('masks the sprites: the mask keeps exactly the pixels the sprite leaves clear', () => {
    const shape = maskedShape(['gg'], 1);
    expect(shape.slice(0, 2)).toEqual([2, 1]);
    // the first byte: its left pixel clear, its right one the sprite's
    expect(shape[2]).toBe(0xaa);
    expect(shape[3] & 0xaa).toBe(0);
  });

  it('addresses the screen lines as the CRTC lays them out in mode 0', () => {
    const lines = lineTable();
    expect(lines.slice(0, 9)).toEqual([0, 0x800, 0x1000, 0x1800, 0x2000, 0x2800, 0x3000, 0x3800, 80]);
  });

  it('writes the moves of a solution as the replay reads them', () => {
    const bytes = replayBytes([
      { at: 300, rate: 80 },
      { at: 301, x: 10, y: 20, role: 'melter' },
    ]);
    expect([...bytes]).toEqual([44, 1, 80, 0, 12, 45, 1, 10, 20, 6, 0xff, 0xff]);
    expect(() =>
      replayBytes([
        { at: 5, rate: 1 },
        { at: 4, rate: 1 },
      ]),
    ).toThrow(/order/);
  });

  it(
    'boots from its disc to the title and plays level 1 with random keys without harm',
    { timeout: 300_000 },
    () => {
      const cpc = bootBloblins();
      const ram = cpc.memory.ram;
      expect(ram[symbol('frames')]).toBeGreaterThan(0);
      startLevel(cpc);
      cpc.run(CPU_CLOCK);
      expect(ram[symbol('alive')] + ram[symbol('released')]).toBeGreaterThan(0);
      const keys = [
        CpcKey.CursorLeft,
        CpcKey.CursorRight,
        CpcKey.CursorUp,
        CpcKey.CursorDown,
        CpcKey.Space,
        CpcKey.K1,
        CpcKey.K5,
        CpcKey.K7,
        CpcKey.Tab,
      ];
      let seed = 11;
      const random = (): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
      for (let t = 0; t < 60; t++) {
        const down = keys.filter(() => random() < 0.3);
        for (const k of down) cpc.keyboard.press(k);
        cpc.run(CPU_CLOCK / 5);
        for (const k of down) cpc.keyboard.release(k);
        expect(cpc.cpu.pc < 0x4000).toBe(true);
      }
      // the code and its data stay as loaded
      const end = symbol('data_end');
      expect(ram.subarray(RUN_AT, symbol('ram_config'))).toEqual(
        game.code.subarray(0, symbol('ram_config') - RUN_AT),
      );
      expect(ram.subarray(symbol('palette'), end)).toEqual(
        game.code.subarray(symbol('palette') - RUN_AT, end - RUN_AT),
      );
    },
  );

  it('keeps a steady pace with 40 blobs out: 50 frames, 16 or 17 updates', { timeout: 300_000 }, () => {
    const cpc = bootBloblins();
    const ram = cpc.memory.ram;
    startLevel(cpc);
    ram[symbol('total')] = 40;
    ram[symbol('rate')] = 99;
    cpc.run(12 * CPU_CLOCK);
    expect(ram[symbol('alive')]).toBe(40);
    const before = ram[symbol('updates')];
    cpc.run(3 * CPU_CLOCK);
    const updates = (ram[symbol('updates')] - before + 256) & 255;
    expect(updates).toBeGreaterThanOrEqual(49);
  });

  it('finds the level of a code typed on the title', { timeout: 300_000 }, () => {
    const cpc = bootBloblins();
    const ram = cpc.memory.ram;
    press(cpc, CpcKey.P);
    const code = allLevels()[4].code;
    const letters: Record<string, CpcKey> = {
      A: CpcKey.A,
      B: CpcKey.B,
      C: CpcKey.C,
      D: CpcKey.D,
      E: CpcKey.E,
      F: CpcKey.F,
      G: CpcKey.G,
      H: CpcKey.H,
      I: CpcKey.I,
      J: CpcKey.J,
      K: CpcKey.K,
      L: CpcKey.L,
      M: CpcKey.M,
      N: CpcKey.N,
      O: CpcKey.O,
      P: CpcKey.P,
      Q: CpcKey.Q,
      R: CpcKey.R,
      S: CpcKey.S,
      T: CpcKey.T,
      U: CpcKey.U,
      V: CpcKey.V,
      W: CpcKey.W,
      X: CpcKey.X,
      Y: CpcKey.Y,
      Z: CpcKey.Z,
    };
    for (const ch of code) press(cpc, letters[ch]);
    cpc.run(CPU_CLOCK / 2);
    expect(ram[symbol('level')]).toBe(4);
    expect(ram[symbol('unlocked')]).toBeGreaterThanOrEqual(4);
  });

  it('keeps IX in a splitter going off', { timeout: 300_000 }, () => {
    const cpc = bootBloblins();
    const ram = cpc.memory.ram;
    startLevel(cpc);
    cpc.run(2 * CPU_CLOCK);
    const cpu = cpc.cpu;
    const RETURN = 0x3ff0;
    const IX = symbol('blobs');
    expect(ram[IX]).toBeGreaterThan(0);
    cpu.iff1 = cpu.iff2 = false;
    cpu.sp -= 2;
    ram[cpu.sp] = RETURN & 0xff;
    ram[cpu.sp + 1] = RETURN >> 8;
    cpu.pc = symbol('blob_split');
    cpu.ix = IX;
    for (let n = 0; n < 500_000 && cpu.pc !== RETURN; n++) cpc.stepInstruction();
    expect(cpu.pc).toBe(RETURN);
    expect(cpu.ix).toBe(IX);
  });

  it('loses level 1 when nobody is given a role', { timeout: 300_000 }, () => {
    const result = replay(1, []);
    expect(result.won).toBe(false);
  });

  for (const [i, moves] of SOLUTIONS.entries())
    it(`wins level ${i + 1} with its recorded solution`, { timeout: 300_000 }, () => {
      const level = allLevels()[i];
      const result = replay(i + 1, moves);
      expect(result.saved).toBeGreaterThanOrEqual(level.need);
      expect(result.won).toBe(true);
    });

  it(
    'wins level 1 with its solution at the speed the player sees, drawing every update',
    { timeout: 300_000 },
    () => {
      const cpc = bootBloblins();
      const ram = cpc.memory.ram;
      ram.set(replayBytes(SOLUTIONS[0]), symbol('replay_buf'));
      startLevel(cpc);
      for (let s = 0; s < 90 && !ram[symbol('level_over')]; s++) cpc.run(CPU_CLOCK);
      cpc.run(CPU_CLOCK);
      expect(ram[symbol('won')]).toBe(1);
      expect(ram[symbol('saved')]).toBeGreaterThanOrEqual(allLevels()[0].need);
    },
  );
});
