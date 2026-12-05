/**
 * Plays NEON HEAT headless: boots the CPC from the disc, runs the loader,
 * then follows a script of actions and saves screenshots.
 *
 * Usage: npx tsx games/neonheat/play.ts [--disk disk/neonheat.dsk] [--out dir] action...
 * Actions: wait:SECONDS  hold:KEYS:SECONDS (keys: u d l r f, e.g. hold:uf:0.5)
 *          shot:NAME  peek:SYMBOL[:COUNT]  seek:SECONDS (walk to a car)
 *          auto:SECONDS[:MISSION] (the autopilot plays until that mission starts)
 *          tp:SX:SY:X:Y (teleport)  set:SYMBOL:VALUE
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { Cpc, CPU_CLOCK, SCREEN_HEIGHT, SCREEN_WIDTH } from '../../src/cpc/cpc';
import { CpcKey } from '../../src/cpc/keyboard';
import { parseDsk } from '../../src/disk/dsk';
import { KeyboardInput } from '../../src/input';
import { png } from './assets/common';
import { Autoplay } from './autoplay';
import { buildGame } from './build';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    disk: { type: 'string', default: 'disk/neonheat.dsk' },
    out: { type: 'string', default: 'games/neonheat/build/shots' },
    slow: { type: 'boolean', default: false },
  },
});

const KEYS: Record<string, CpcKey> = {
  u: CpcKey.CursorUp,
  d: CpcKey.CursorDown,
  l: CpcKey.CursorLeft,
  r: CpcKey.CursorRight,
  f: CpcKey.Space,
};

const game = buildGame();
const symbols = game.symbols;
const symbol = (name: string): number => {
  const value = symbols.get(name);
  if (value === undefined) throw new Error(`No symbol ${name}`);
  return value;
};
// the disc must be the build the symbols come from
if (values.slow && !readFileSync(values.disk).includes(Buffer.from(game.code.subarray(0, 64)))) {
  throw new Error(`${values.disk} is not the current build: run npm run neonheat first`);
}
const cpc = new Cpc({
  system: new Uint8Array(readFileSync('public/roms/cpc6128.rom')),
  upper: { 7: new Uint8Array(readFileSync('public/roms/amsdos.rom')) },
});
cpc.insertDisk(parseDsk(new Uint8Array(readFileSync(values.disk))));
const input = new KeyboardInput(cpc.keyboard);
cpc.onFrame = () => {
  input.tick();
};
mkdirSync(values.out, { recursive: true });

cpc.run(2 * CPU_CLOCK);
if (values.slow) {
  // the real thing: the BASIC loader and the disc
  input.typeText('RUN"NEONHEAT\n');
  cpc.run(1 * CPU_CLOCK);
} else {
  // what the loader leaves in memory, then a jump to the code
  const ram = cpc.memory.ram;
  ram.set(game.code, 0x100);
  ram.set(game.tiles, 4 * 0x4000);
  ram.set(game.world, 5 * 0x4000);
  ram.set(game.title, 6 * 0x4000);
  ram.set(game.title, 0xc000);
  cpc.ioWrite(0x7f00, 0x8c); // mode 0, ROMs off: the RAM at &0100 shows
  cpc.cpu.halted = false;
  cpc.cpu.pc = 0x100;
}

/** Main RAM byte (bank 0-3), whatever the current configuration. */
const peek = (addr: number): number => cpc.memory.ram[addr];
const autoplay = new Autoplay(cpc, symbols, game.world, (line) => {
  console.log(line);
});

for (const action of positionals) {
  const [kind, a, b] = action.split(':');
  if (kind === 'wait') cpc.run(Number(a) * CPU_CLOCK);
  else if (kind === 'hold') {
    const keys = [...a].map((k) => KEYS[k]);
    for (const k of keys) cpc.keyboard.press(k);
    cpc.run(Number(b) * CPU_CLOCK);
    for (const k of keys) cpc.keyboard.release(k);
    cpc.run(0.1 * CPU_CLOCK);
  } else if (kind === 'shot') {
    const w = SCREEN_WIDTH / 2;
    const buffer = cpc.video.frameBuffer;
    const file = join(values.out, `${a}.png`);
    writeFileSync(
      file,
      png(w, SCREEN_HEIGHT, (x, y) => {
        const abgr = buffer[y * SCREEN_WIDTH + x * 2];
        return [abgr & 0xff, (abgr >> 8) & 0xff, (abgr >> 16) & 0xff];
      }),
    );
    console.log(`shot ${file}, pc=${cpc.cpu.pc.toString(16)}`);
  } else if (kind === 'peek') {
    const addr = a.startsWith('&') ? parseInt(a.slice(1), 16) : symbols.get(a.toUpperCase());
    if (addr === undefined) throw new Error(`No symbol ${a}`);
    const bytes = Array.from({ length: b ? Number(b) : 1 }, (_, i) => peek(addr + i));
    console.log(`${a} (&${addr.toString(16)}): ${bytes.join(' ')}`);
  } else if (kind === 'seek') {
    // walk towards the nearest car for up to A seconds, then press fire
    const ents = symbol('ENTS');
    const word = (addr: number): number => {
      const v = peek(addr) | (peek(addr + 1) << 8);
      return v >= 0x8000 ? v - 0x10000 : v;
    };
    for (let t = 0; t < Number(a) * 10; t++) {
      const px = word(ents + 1);
      const py = word(ents + 3);
      let best: [number, number, number] | undefined;
      for (let slot = 1; slot < 8; slot++) {
        const e = ents + slot * 16;
        if (peek(e) !== 1) continue;
        const dx = word(e + 1) - px;
        const dy = word(e + 3) - py;
        const d = Math.abs(dx) + Math.abs(dy);
        if (!best || d < best[0]) best = [d, dx, dy];
      }
      if (!best) {
        cpc.run(0.1 * CPU_CLOCK);
        continue;
      }
      const [d, dx, dy] = best;
      const keys: CpcKey[] = [];
      if (d < 14) keys.push(CpcKey.Space);
      else if (Math.abs(dx) > Math.abs(dy)) keys.push(dx < 0 ? CpcKey.CursorLeft : CpcKey.CursorRight);
      else keys.push(dy < 0 ? CpcKey.CursorUp : CpcKey.CursorDown);
      for (const k of keys) cpc.keyboard.press(k);
      cpc.run(0.1 * CPU_CLOCK);
      for (const k of keys) cpc.keyboard.release(k);
      if (peek(ents) === 1) {
        console.log(`in a car after ${(t / 10).toFixed(1)}s`);
        break;
      }
    }
  } else if (kind === 'tp') {
    // teleport: the game's own screen change does the redraw (tp:SX:SY:X:Y)
    const [sx, sy, x, y] = action.split(':').slice(1).map(Number);
    const ram = cpc.memory.ram;
    const ents = symbol('ENTS');
    const local = sx > 0 ? x + 320 : x - 320;
    ram[symbol('SCR_X')] = sx > 0 ? sx - 1 : 1;
    ram[symbol('SCR_Y')] = sy;
    ram[ents + 1] = local & 0xff;
    ram[ents + 2] = (local >> 8) & 0xff;
    ram[ents + 3] = y & 0xff;
    ram[ents + 4] = y >> 8;
    cpc.run(0.3 * CPU_CLOCK);
  } else if (kind === 'auto') {
    const ok = autoplay.play(Number(a), b ? Number(b) : 99);
    console.log(ok ? `reached mission ${b}` : 'autopilot gave up');
  } else if (kind === 'set') {
    const addr = a.startsWith('&') ? parseInt(a.slice(1), 16) : symbols.get(a.toUpperCase());
    if (addr === undefined) throw new Error(`No symbol ${a}`);
    cpc.memory.ram[addr] = Number(b);
  } else throw new Error(`Unknown action ${action}`);
}
