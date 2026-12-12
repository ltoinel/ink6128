import { beforeAll, describe, expect, it } from 'vitest';
import { buildGame, hills, lineTable, WORLD_BYTES } from '../disks/aurora/build';
import { SCREEN_WIDTH } from '../src/cpc/video';
import type { BootedDisc, DiscOptions } from './helpers/boot-disc';
import {
  AURORA_HALF,
  AURORA_MOVES,
  auroraFirstHalf,
  playAurora,
  startAurora as start,
} from './helpers/play-throughs';
import { gameAt } from './helpers/snapshots';

/**
 * A CPC that has loaded Aurora Rescue from its disc and shows the title: the
 * loader brings the title picture and the game in, then the title plays.
 * Loaded once for the run, resumed by each test; and the same machine where
 * the first half of the play-through below ends.
 */
let bootAurora: (options?: DiscOptions) => BootedDisc;
let auroraHalfway: () => BootedDisc;
beforeAll(async () => {
  bootAurora = await gameAt('aurora');
  auroraHalfway = await gameAt('aurora', 'aurora-halfway');
});

/** Game updates in a quarter of a minute: 25 a second, at least 20. */
const QUARTER_MINUTE_UPDATES = 15 * 20;

/** The code stays as loaded, and the data after the variables too: palette, tables, font, sprites, music. */
function expectIntact({ cpc, symbol }: BootedDisc): void {
  const game = buildGame();
  const ram = cpc.memory.ram;
  const codeEnd = symbol('txt_press');
  expect(ram.subarray(0x100, codeEnd)).toEqual(game.code.subarray(0, codeEnd - 0x100));
  const dataEnd = symbol('data_end');
  expect(ram.subarray(symbol('palette'), dataEnd)).toEqual(game.code.subarray(symbol('palette') - 0x100));
}

/** After each move: the CPU runs the game's code (below the screens) or the firmware's. */
const inGameCode = (aurora: BootedDisc) => (): void => {
  const pc = aurora.cpc.cpu.pc;
  expect(pc < 0x4000 || pc >= 0xc000).toBe(true);
};

describe('Aurora Rescue', () => {
  it('lays the hills round the planet so that they join up', () => {
    const h = hills();
    expect(h).toHaveLength(WORLD_BYTES);
    expect(Math.abs(h[0] - h[WORLD_BYTES - 1])).toBeLessThanOrEqual(2);
    expect(Math.min(...h)).toBeGreaterThanOrEqual(150);
    expect(Math.max(...h)).toBeLessThanOrEqual(186);
  });

  it('addresses the screen lines as the CRTC lays them out in mode 0', () => {
    const lines = lineTable();
    expect(lines.slice(0, 9)).toEqual([0, 0x800, 0x1000, 0x1800, 0x2000, 0x2800, 0x3000, 0x3800, 80]);
    expect(lines[199]).toBe(24 * 80 + 7 * 0x800);
  });

  // Half a minute of play with random keys, firing most of the time: the code
  // stays as loaded, the game keeps updating at 25 updates a second. In two
  // halves, each within a test's time under coverage: the second resumes the
  // machine where the first one ends (made once for the run).
  it('boots from its disc, starts a game and plays the first quarter of a minute without harm', () => {
    const aurora = bootAurora();
    expect(aurora.cpc.memory.ram[aurora.symbol('frames')]).toBeGreaterThan(0);
    const updates = auroraFirstHalf(aurora, inGameCode(aurora));
    expectIntact(aurora);
    expect(updates).toBeGreaterThan(QUARTER_MINUTE_UPDATES);
  });

  it('starts a game on wave 1 with three lives', () => {
    const aurora = bootAurora();
    const ram = aurora.cpc.memory.ram;
    aurora.input.run(1);
    start(aurora);
    expect(ram[aurora.symbol('wave')]).toBe(1);
    expect(ram[aurora.symbol('lives')]).toBe(3);
  });

  it('plays the second quarter of a minute without harm', () => {
    const aurora = auroraHalfway();
    const updates = playAurora(aurora, AURORA_HALF, AURORA_MOVES, inGameCode(aurora));
    expectIntact(aurora);
    expect(updates).toBeGreaterThan(QUARTER_MINUTE_UPDATES);
  });

  it('keeps IX in the routines its loops over raiders and shots call', () => {
    const aurora = bootAurora();
    const { cpc, symbol } = aurora;
    start(aurora);
    const ram = cpc.memory.ram;
    const cpu = cpc.cpu;
    const RETURN = 0x3ff0; // free RAM below the screens: where the call returns to
    /** Calls a routine of the game with interrupts off, until it returns. */
    const call = (routine: string): void => {
      cpu.iff1 = cpu.iff2 = false;
      cpu.sp -= 2;
      ram[cpu.sp] = RETURN & 0xff;
      ram[cpu.sp + 1] = RETURN >> 8;
      cpu.pc = symbol(routine);
      for (let n = 0; n < 200_000 && cpu.pc !== RETURN; n++) cpc.stepInstruction();
      expect(cpu.pc).toBe(RETURN);
    };
    const IX = symbol('enemies');
    cpu.ix = IX;
    cpu.b = 16;
    cpu.c = 100;
    cpu.e = 0xff;
    cpu.h = 0;
    cpu.l = 0;
    call('explode');
    expect(cpu.ix).toBe(IX);
    // the ship hit while it carries a colonist
    ram[symbol('ship_safe')] = 0;
    ram[symbol('ship_dead')] = 0;
    ram[symbol('carrying')] = 0;
    cpu.ix = IX;
    call('kill_ship');
    expect(cpu.ix).toBe(IX);
    expect(ram[symbol('ship_dead')]).toBeGreaterThan(0);
  });

  it('shimmers the title, then paints the sky in bands of colour and shakes when the ship dies', () => {
    const aurora = bootAurora({ picture: true });
    const { cpc, symbol } = aurora;
    const pen = symbol('PEN_GREEN');
    // the title turns the aurora's greens round
    const seen = new Set<number>();
    for (let i = 0; i < 6; i++) {
      aurora.input.run(0.1);
      seen.add(cpc.gateArray.inks[pen]);
    }
    expect(seen.size).toBe(3);

    start(aurora);
    aurora.input.run(2);
    // the most common colour of each line of the picture: the HUD on black,
    // then the sky's bands and the ground
    const buffer = cpc.video.frameBuffer;
    const backgrounds = new Set<number>();
    for (let y = 0; y < buffer.length / SCREEN_WIDTH; y++) {
      const count = new Map<number, number>();
      for (let x = 0; x < SCREEN_WIDTH; x++) {
        const c = buffer[y * SCREEN_WIDTH + x];
        count.set(c, (count.get(c) ?? 0) + 1);
      }
      backgrounds.add([...count].sort((a, b) => b[1] - a[1])[0][0]);
    }
    expect(backgrounds.size).toBeGreaterThanOrEqual(4);

    // the death of the ship moves the horizontal sync to and fro, then puts it back
    const hsync = (): number => cpc.crtc.regs[2];
    const before = hsync();
    cpc.memory.ram[symbol('shake')] = 6;
    const positions = new Set<number>();
    for (let i = 0; i < 12; i++) {
      aurora.input.run(1 / 25);
      positions.add(hsync());
    }
    expect(positions.size).toBeGreaterThan(1);
    expect(hsync()).toBe(before);
  });
});
