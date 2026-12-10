/**
 * Plays Bloblins headless: builds the disc, boots the CPC from it with
 * RUN"BLOBLINS (once: then from a snapshot of the title in build/), then
 * follows a script of actions from the title and saves screenshots.
 *
 * Usage: npx tsx disks/bloblins/tools/play.ts [--out dir] action...
 * Actions: wait:SECONDS  hold:KEYS:SECONDS (keys: u d l r f t p, 1-7, e for Esc)
 *          press:KEYS  release:KEYS (keys stay down between the two)
 *          shot:NAME  peek:SYMBOL[:COUNT]  set:SYMBOL:VALUE
 *          level:N  (choose level N, 1-10, on the title)
 *          solve:N  (load level N's recorded solution, to replay when it starts)
 *          move:AT:X:Y:ROLE or move:AT:rate:R (a move to replay, as in assets/solutions.ts)
 *          speed:SECONDS (the free time of an update, and the time by routine)
 *          map:NAME (the level's picture and its blobs, also in turbo)
 *          until:TICK (run until the level's update TICK)  blobs (list the blobs)
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { CPU_CLOCK, SCREEN_HEIGHT, SCREEN_WIDTH } from '../../../src/cpc/cpc';
import { CpcKey } from '../../../src/cpc/keyboard';
import { loadSnapshot, saveSnapshot } from '../../../src/cpc/snapshot';
import { parseDsk } from '../../../src/disk/dsk';
import { KeyboardInput } from '../../../src/input';
import { nodeCpc6128 } from '../../../scripts/roms';
import { png } from '../../lib/png';
import { build, buildGame } from '../build';
import type { Role } from '../assets/levels';
import { PEN, penPng, pixelPen } from '../assets/palette';
import { replayBytes, SOLUTIONS, type Move } from '../assets/solutions';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { out: { type: 'string', default: 'disks/bloblins/build/shots' } },
});

const KEYS: Record<string, CpcKey> = {
  u: CpcKey.CursorUp,
  d: CpcKey.CursorDown,
  l: CpcKey.CursorLeft,
  r: CpcKey.CursorRight,
  f: CpcKey.Space,
  t: CpcKey.Tab,
  p: CpcKey.P,
  e: CpcKey.Esc,
  '1': CpcKey.K1,
  '2': CpcKey.K2,
  '3': CpcKey.K3,
  '4': CpcKey.K4,
  '5': CpcKey.K5,
  '6': CpcKey.K6,
  '7': CpcKey.K7,
};

const game = buildGame();
const cpc = nodeCpc6128();
cpc.insertDisk(parseDsk(build(game)));
const input = new KeyboardInput(cpc.keyboard);
cpc.onFrame = () => {
  input.tick();
};
mkdirSync(values.out, { recursive: true });

const address = (name: string): number => {
  const addr = name.startsWith('&') ? parseInt(name.slice(1), 16) : game.symbols.get(name.toUpperCase());
  if (addr === undefined) throw new Error(`No symbol ${name}`);
  return addr;
};
const ram = cpc.memory.ram;

// Boots to the title once, then starts from a snapshot of it while the disc stays the same.
const disc = build(game);
const boot = join(
  'disks/bloblins/build',
  `title-${createHash('sha1').update(disc).digest('hex').slice(0, 12)}.sna`,
);
if (existsSync(boot)) loadSnapshot(cpc, new Uint8Array(readFileSync(boot)));
else {
  cpc.run(2 * CPU_CLOCK);
  input.typeText('RUN"BLOBLINS\n');
  for (let s = 0; s < 80 && ram[address('frames')] < 25; s++) cpc.run(CPU_CLOCK);
  writeFileSync(boot, saveSnapshot(cpc));
}
const word = (name: string): number => ram[address(name)] | (ram[address(name) + 1] << 8);

const moves: Move[] = [];
const STATES = [
  '-',
  'walk',
  'fall',
  'float',
  'climb',
  'bounce',
  'stretch',
  'melt',
  'squeeze',
  'splat',
  'home',
  'fizz',
];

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
    console.log(`shot ${file}, pc=${cpc.cpu.pc.toString(16)}, tick=${word('level_ticks')}`);
  } else if (kind === 'peek') {
    const addr = address(a);
    const bytes = Array.from({ length: b ? Number(b) : 1 }, (_, i) => ram[addr + i]);
    console.log(`${a} (&${addr.toString(16)}): ${bytes.join(' ')}`);
  } else if (kind === 'set') ram[address(a)] = Number(b);
  else if (kind === 'level') {
    ram[address('level')] = Number(a) - 1;
    ram[address('unlocked')] = Math.max(ram[address('unlocked')], Number(a) - 1);
  } else if (kind === 'solve') {
    const bytes = replayBytes(SOLUTIONS[Number(a) - 1]);
    ram.set(bytes, address('replay_buf'));
  } else if (kind === 'move') {
    // move:AT:X:Y:ROLE, or move:AT:rate:R
    const [, at, x, y, role] = action.split(':');
    moves.push(
      x === 'rate'
        ? { at: Number(at), rate: Number(y) }
        : { at: Number(at), x: Number(x), y: Number(y), role: role as Role },
    );
    ram.set(replayBytes(moves), address('replay_buf'));
  } else if (kind === 'speed') {
    // speed:SECONDS: the share of the time spent waiting in flip, and the time by routine
    const labels = [...game.symbols]
      .filter(([k, v]) => v >= 0x100 && v < 0x4000 && !k.includes('.'))
      .sort((x, y) => x[1] - y[1]);
    const routine = (pc: number): string => labels.filter(([, v]) => v <= pc).pop()?.[0] ?? '?';
    const [wait, go] = [address('flip.wait'), address('flip.go')];
    const before = ram[address('updates')];
    let total = 0;
    let idle = 0;
    let busy = 0; // the time of this update's work (and interrupts), up to its flip
    const works: number[] = [];
    let worst = 0;
    let worstBy = new Map<string, number>();
    let now = new Map<string, number>();
    const by = new Map<string, number>();
    while (total < Number(a) * 1_000_000) {
      const pc = cpc.cpu.pc;
      const us = cpc.stepInstruction();
      total += us;
      if (pc === go) {
        works.push(busy);
        if (busy > worst) [worst, worstBy] = [busy, now];
        busy = 0;
        now = new Map();
      }
      if (pc >= wait && pc < go) idle += us;
      else {
        busy += us;
        if (pc < 0x4000) by.set(routine(pc), (by.get(routine(pc)) ?? 0) + us);
        if (pc < 0x4000) now.set(routine(pc), (now.get(routine(pc)) ?? 0) + us);
      }
    }
    works.shift(); // from the start of the measure, not of an update
    works.sort((x, y) => x - y);
    console.log(
      `work an update: median ${(works[works.length >> 1] / 1000).toFixed(1)} ms, most ${works
        .slice(-4)
        .map((w) => (w / 1000).toFixed(1))
        .join(' ')} ms`,
    );
    const updates = (ram[address('updates')] - before + 256) & 255;
    console.log(
      `${updates} updates in ${a} s, free ${((100 * idle) / total).toFixed(1)} %, ${(total / updates / 1000).toFixed(1)} ms an update`,
    );
    for (const [k, v] of [...by].sort((x, y) => y[1] - x[1]).slice(0, 14))
      console.log(`  ${k.padEnd(18)} ${((100 * v) / total).toFixed(1)} %`);
    console.log('the longest update:');
    for (const [k, v] of [...worstBy].sort((x, y) => y[1] - x[1]).slice(0, 8))
      console.log(`  ${k.padEnd(18)} ${(v / 1000).toFixed(1)} ms`);
  } else if (kind === 'map') {
    // map:NAME: the level's master picture with the blobs as white marks, even in turbo
    const master = address('master');
    const marks = new Set<number>();
    for (let i = 0; i < 40; i++) {
      const at = address('blobs') + i * 12;
      if (ram[at] && ram[at] < 9)
        for (let dy = 0; dy < 3; dy++) marks.add((ram[at + 2] - dy) * 160 + ram[at + 1]);
    }
    const file = join(values.out, `${a}.png`);
    writeFileSync(
      file,
      penPng(
        160,
        160,
        (x, y) => (marks.has(y * 160 + x) ? PEN.white : pixelPen(ram[master + y * 80 + (x >> 1)], x & 1)),
        2,
      ),
    );
    console.log(`map ${file}, tick=${word('level_ticks')}`);
  } else if (kind === 'until') {
    while (word('level_ticks') < Number(a) && !ram[address('finished')] && !ram[address('level_over')])
      cpc.run(CPU_CLOCK / 100);
  } else if (kind === 'blobs') {
    const base = address('blobs');
    const size = 12;
    const lines: string[] = [];
    for (let i = 0; i < 40; i++) {
      const s = ram[base + i * size];
      if (!s) continue;
      const [, x, y, dir, flags, fall, , count, split] = ram.subarray(
        base + i * size,
        base + i * size + size,
      );
      lines.push(
        `#${i} ${STATES[s]} x=${x} y=${y} dir=${dir === 1 ? 'R' : 'L'} f=${flags} fall=${fall} n=${count} split=${split}`,
      );
    }
    console.log(
      `tick ${word('level_ticks')}: out ${ram[address('alive')]} saved ${ram[address('saved')]} lost ${ram[address('lost')]}`,
    );
    console.log(lines.join('\n'));
  } else throw new Error(`Unknown action ${action}`);
}
