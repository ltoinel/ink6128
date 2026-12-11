/**
 * Bloblins's own keys and actions for the headless player
 * (npm run play -- bloblins ...):
 *
 *   title                    wait until the game has loaded and shows its title
 *   level:N                  choose level N (1-10) on the title
 *   solve:N                  load level N's recorded solution, replayed when it starts
 *   move:AT:X:Y:ROLE         add a move to replay (move:AT:rate:R sets the rate), as in
 *                            assets/solutions.ts
 *   until:TICK               run until the level's update TICK, or its end
 *   blobs                    list the blobs and the counts
 *   map:NAME                 the level's master picture with the blobs marked, as
 *                            build/shots/NAME.png (also with turbo, which draws nothing)
 *   speed:SECONDS            the free time of an update, and the time by routine
 *
 * Keys: t is Tab (the next role), e is Esc (give up), p pause; 1-7 choose a role.
 * set:turbo:1 before starting a level plays it without drawing or waiting.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CpcKey } from '../../../src/cpc/keyboard';
import {
  parseNumber,
  routineAt,
  routines,
  type CustomAction,
  type DiscPlayer,
  type KeyMap,
} from '../../lib/player';
import { ROLES, type Role } from '../assets/levels';
import { PEN, penPng, pixelPen } from '../assets/palette';
import { replayBytes, SOLUTIONS, type Move } from '../assets/solutions';
import { buildGame } from '../build';

export const keys: KeyMap = { t: CpcKey.Tab, e: CpcKey.Esc, p: CpcKey.P };

const SHOTS = fileURLToPath(new URL('../build/shots/', import.meta.url));
/** Blob records (src/blobs.asm): 40 of 12 bytes; state, x, y, direction, flags, fall, timer, count, split. */
const MAX_BLOBS = 40;
const B_SIZE = 12;
const LIVING = 9;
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
/** The playfield: 160 x 160 pixels, the master picture 80 bytes a line. */
const PLAY = 160;
const MASTER_LINE = 80;
/** The frames of the title's music before the game counts as loaded. */
const LOADED_FRAMES = 25;
const LOAD_SECONDS = 80;
const STEP = 0.01;
const MICROSECONDS = 1e6;

const word = (player: DiscPlayer, name: string): number => {
  const [lo, hi] = player.peek(name, 2);
  return lo | (hi << 8);
};

/** The moves added by move:, for each player. */
const recorded = new WeakMap<DiscPlayer, Move[]>();

const title: CustomAction = (player) => {
  if (!player.until(() => player.peek('frames')[0] >= LOADED_FRAMES, LOAD_SECONDS))
    throw new Error('No title');
};

const level: CustomAction = (player, [n]) => {
  const index = parseNumber(n, 'level') - 1;
  player.poke('level', index);
  player.poke('unlocked', Math.max(player.peek('unlocked')[0], index));
};

const solve: CustomAction = (player, [n]) => {
  player.cpc.memory.ram.set(
    replayBytes(SOLUTIONS[parseNumber(n, 'solve') - 1]),
    player.address('replay_buf'),
  );
};

const move: CustomAction = (player, [at, x, y, role]) => {
  const moves = recorded.get(player) ?? [];
  recorded.set(player, moves);
  const tick = parseNumber(at, 'move');
  if (x === 'rate') moves.push({ at: tick, rate: parseNumber(y, 'move') });
  else {
    if (!(ROLES as readonly string[]).includes(role)) throw new Error(`move: no role ${role}`);
    moves.push({ at: tick, x: parseNumber(x, 'move'), y: parseNumber(y, 'move'), role: role as Role });
  }
  player.cpc.memory.ram.set(replayBytes(moves), player.address('replay_buf'));
};

const until: CustomAction = (player, [tick]) => {
  const end = parseNumber(tick, 'until');
  while (word(player, 'level_ticks') < end && !player.peek('finished')[0] && !player.peek('level_over')[0])
    player.run(STEP);
};

const blobs: CustomAction = (player) => {
  const [alive, saved, lost] = ['alive', 'saved', 'lost'].map((n) => player.peek(n)[0]);
  player.log(`tick ${word(player, 'level_ticks')}: out ${alive} saved ${saved} lost ${lost}`);
  for (let i = 0; i < MAX_BLOBS; i++) {
    const [s, x, y, dir, flags, fall, , count, split] = player.peek(`blobs+${i * B_SIZE}`, B_SIZE);
    if (s)
      player.log(
        `#${i} ${STATES[s]} x=${x} y=${y} dir=${dir === 1 ? 'R' : 'L'} f=${flags} fall=${fall} n=${count} split=${split}`,
      );
  }
};

const map: CustomAction = (player, [name]) => {
  const ram = player.cpc.memory.ram;
  const master = player.address('master');
  const marks = new Set<number>();
  for (let i = 0; i < MAX_BLOBS; i++) {
    const [s, x, y] = player.peek(`blobs+${i * B_SIZE}`, 3);
    if (s && s < LIVING) for (let dy = 0; dy < 3; dy++) marks.add((y - dy) * PLAY + x);
  }
  mkdirSync(SHOTS, { recursive: true });
  const file = join(SHOTS, `${name}.png`);
  writeFileSync(
    file,
    penPng(PLAY, PLAY, (x, y) =>
      marks.has(y * PLAY + x) ? PEN.white : pixelPen(ram[master + y * MASTER_LINE + (x >> 1)], x & 1),
    ),
  );
  player.log(`map ${file}, tick=${word(player, 'level_ticks')}`);
};

/** The flip's wait loop is the free time; the work of an update runs from one flip to the next. */
const speed: CustomAction = (player, [seconds]) => {
  const { cpc } = player;
  const list = routines(player.symbols, buildGame().labels); // labels, not EQU constants
  const routine = (pc: number): string => routineAt(list, pc)?.name.toLowerCase() ?? '?';
  const [wait, go] = [player.address('flip.wait'), player.address('flip.go')];
  const before = player.peek('updates')[0];
  let total = 0;
  let idle = 0;
  let busy = 0;
  const works: number[] = [];
  const by = new Map<string, number>();
  while (total < parseNumber(seconds, 'speed') * MICROSECONDS) {
    const pc = cpc.cpu.pc;
    const us = cpc.stepInstruction();
    total += us;
    if (pc === go) {
      works.push(busy);
      busy = 0;
    }
    if (pc >= wait && pc < go) idle += us;
    else {
      busy += us;
      by.set(routine(pc), (by.get(routine(pc)) ?? 0) + us);
    }
  }
  works.shift(); // from the start of the measure, not of an update
  works.sort((x, y) => x - y);
  const ms = (us: number): string => (us / 1000).toFixed(1);
  const updates = (player.peek('updates')[0] - before + 256) & 255;
  player.log(`${updates} updates in ${seconds} s, free ${((100 * idle) / total).toFixed(1)} %`);
  player.log(
    `work of an update: median ${ms(works[works.length >> 1])} ms, most ${ms(works.at(-1) ?? 0)} ms`,
  );
  for (const [k, v] of [...by].sort((x, y) => y[1] - x[1]).slice(0, 12))
    player.log(`  ${((100 * v) / total).toFixed(1).padStart(5)} %  ${k}`);
};

export const actions = { title, level, solve, move, until, blobs, map, speed };
