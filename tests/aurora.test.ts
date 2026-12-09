import { describe, expect, it } from 'vitest';
import { buildGame, build, hills, lineTable, WORLD_BYTES } from '../disks/aurora/build';
import { CPU_CLOCK } from '../src/cpc/cpc';
import { SCREEN_WIDTH } from '../src/cpc/video';
import { CpcKey } from '../src/cpc/keyboard';
import { parseDsk } from '../src/disk/dsk';
import { KeyboardInput } from '../src/input';
import { nodeCpc6128 } from '../scripts/roms';

/** A CPC that has loaded Aurora Rescue from its disc and shows the title. */
function bootAurora(): {
  cpc: ReturnType<typeof nodeCpc6128>;
  game: ReturnType<typeof buildGame>;
  symbol: (name: string) => number;
} {
  const game = buildGame();
  const symbol = (name: string): number => {
    const value = game.symbols.get(name.toUpperCase());
    if (value === undefined) throw new Error(`No symbol ${name}`);
    return value;
  };
  const cpc = nodeCpc6128();
  cpc.insertDisk(parseDsk(build(game)));
  const input = new KeyboardInput(cpc.keyboard);
  cpc.onFrame = () => {
    input.tick();
  };
  cpc.run(2 * CPU_CLOCK);
  input.typeText('RUN"AURORA\n');
  // the loader brings the title picture and the game in, then the title plays
  for (let s = 0; s < 40 && cpc.memory.ram[symbol('frames')] === 0; s++) cpc.run(CPU_CLOCK);
  return { cpc, game, symbol };
}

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

  it('boots from its disc, starts a game and plays half a minute without harm', { timeout: 120_000 }, () => {
    const { cpc, game, symbol } = bootAurora();
    const ram = cpc.memory.ram;
    expect(ram[symbol('frames')]).toBeGreaterThan(0);
    cpc.run(CPU_CLOCK);
    cpc.keyboard.press(CpcKey.Space);
    cpc.run(CPU_CLOCK / 5);
    cpc.keyboard.release(CpcKey.Space);
    cpc.run(CPU_CLOCK);
    expect(ram[symbol('wave')]).toBe(1);
    expect(ram[symbol('lives')]).toBe(3);

    // half a minute of play with random keys, firing most of the time: the
    // code stays as loaded, the game keeps updating, at 25 updates a second
    const keys = [CpcKey.CursorLeft, CpcKey.CursorRight, CpcKey.CursorUp, CpcKey.CursorDown, CpcKey.Space];
    let seed = 7;
    const random = (): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    let updates = 0;
    for (let t = 0; t < 150; t++) {
      const down = keys.filter(() => random() < 0.35);
      if (random() < 0.7) down.push(CpcKey.Space);
      for (const k of down) cpc.keyboard.press(k);
      const before = ram[symbol('ticks')];
      cpc.run(CPU_CLOCK / 5);
      updates += (ram[symbol('ticks')] - before + 256) & 255;
      for (const k of down) cpc.keyboard.release(k);
      expect(cpc.cpu.pc < 0x4000 || cpc.cpu.pc >= 0xc000).toBe(true);
    }
    const codeEnd = symbol('txt_press');
    expect(ram.subarray(0x100, codeEnd)).toEqual(game.code.subarray(0, codeEnd - 0x100));
    // the data after the variables too: palette, tables, font, sprites, music
    const dataEnd = symbol('data_end');
    expect(ram.subarray(symbol('palette'), dataEnd)).toEqual(game.code.subarray(symbol('palette') - 0x100));
    expect(updates).toBeGreaterThan(30 * 20);
  });

  it('keeps IX in the routines its loops over raiders and shots call', { timeout: 60_000 }, () => {
    const { cpc, symbol } = bootAurora();
    cpc.keyboard.press(CpcKey.Space);
    cpc.run(CPU_CLOCK / 5);
    cpc.keyboard.release(CpcKey.Space);
    cpc.run(CPU_CLOCK);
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

  it(
    'shimmers the title, then paints the sky in bands of colour and shakes when the ship dies',
    { timeout: 120_000 },
    () => {
      const { cpc, game, symbol } = bootAurora();
      const pen = game.symbols.get('PEN_GREEN') ?? -1;
      // the title turns the aurora's greens round
      const seen = new Set<number>();
      for (let i = 0; i < 6; i++) {
        cpc.run(CPU_CLOCK / 10);
        seen.add(cpc.gateArray.inks[pen]);
      }
      expect(seen.size).toBe(3);

      cpc.keyboard.press(CpcKey.Space);
      cpc.run(CPU_CLOCK / 5);
      cpc.keyboard.release(CpcKey.Space);
      cpc.run(3 * CPU_CLOCK);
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
        cpc.run(CPU_CLOCK / 25);
        positions.add(hsync());
      }
      expect(positions.size).toBeGreaterThan(1);
      expect(hsync()).toBe(before);
    },
  );
});
