/**
 * Plays Aurora Rescue headless: builds the disc, boots the CPC from it with
 * RUN"AURORA, then follows a script of actions and saves screenshots.
 *
 * Usage: npx tsx disks/aurora/tools/play.ts [--out dir] action...
 * Actions: wait:SECONDS  hold:KEYS:SECONDS (keys: u d l r f b h, e.g. hold:rf:0.5)
 *          press:KEYS  release:KEYS (keys stay down between the two)
 *          shot:NAME  peek:SYMBOL[:COUNT]  set:SYMBOL:VALUE
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { CPU_CLOCK, SCREEN_HEIGHT, SCREEN_WIDTH } from '../../../src/cpc/cpc';
import { CpcKey } from '../../../src/cpc/keyboard';
import { parseDsk } from '../../../src/disk/dsk';
import { KeyboardInput } from '../../../src/input';
import { nodeCpc6128 } from '../../../scripts/roms';
import { png } from '../../lib/png';
import { build, buildGame } from '../build';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { out: { type: 'string', default: 'disks/aurora/build/shots' } },
});

const KEYS: Record<string, CpcKey> = {
  u: CpcKey.CursorUp,
  d: CpcKey.CursorDown,
  l: CpcKey.CursorLeft,
  r: CpcKey.CursorRight,
  f: CpcKey.Space,
  b: CpcKey.B,
  h: CpcKey.H,
};

const game = buildGame();
const cpc = nodeCpc6128();
cpc.insertDisk(parseDsk(build(game)));
const input = new KeyboardInput(cpc.keyboard);
cpc.onFrame = () => {
  input.tick();
};
mkdirSync(values.out, { recursive: true });
cpc.run(2 * CPU_CLOCK);
input.typeText('RUN"AURORA\n');

const address = (name: string): number => {
  const addr = name.startsWith('&') ? parseInt(name.slice(1), 16) : game.symbols.get(name.toUpperCase());
  if (addr === undefined) throw new Error(`No symbol ${name}`);
  return addr;
};

for (const action of positionals) {
  const [kind, a, b] = action.split(':');
  if (kind === 'wait') cpc.run(Number(a) * CPU_CLOCK);
  else if (kind === 'hold') {
    const keys = [...a].map((k) => KEYS[k]);
    for (const k of keys) cpc.keyboard.press(k);
    cpc.run(Number(b) * CPU_CLOCK);
    for (const k of keys) cpc.keyboard.release(k);
    cpc.run(0.1 * CPU_CLOCK);
  } else if (kind === 'press') for (const k of a) cpc.keyboard.press(KEYS[k]);
  else if (kind === 'release') for (const k of a) cpc.keyboard.release(KEYS[k]);
  else if (kind === 'shot') {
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
    const addr = address(a);
    const bytes = Array.from({ length: b ? Number(b) : 1 }, (_, i) => cpc.memory.ram[addr + i]);
    console.log(`${a} (&${addr.toString(16)}): ${bytes.join(' ')}`);
  } else if (kind === 'set') cpc.memory.ram[address(a)] = Number(b);
  else throw new Error(`Unknown action ${action}`);
}
