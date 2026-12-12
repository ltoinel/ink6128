/**
 * The long play-throughs of the game tests, in halves. Playing half a minute
 * of a game takes longer than a test may (30 s) under coverage on a slow
 * machine, so each test plays one half: the first from the title, the second
 * from a snapshot of the machine where the first half ends, made once for
 * the run by tests/global-setup.ts (see snapshot-makers.ts). Made without
 * Vitest, for that setup.
 */
import { CPU_CLOCK, type Cpc } from '../../src/cpc/cpc';
import { CpcKey } from '../../src/cpc/keyboard';
import { loadSnapshot, saveSnapshot } from '../../src/cpc/snapshot';
import { replayBytes, SOLUTIONS } from '../../disks/bloblins/assets/solutions';
import { buildGame } from '../../disks/bloblins/build';
import { nodeCpc6128 } from '../../scripts/roms';
import { resumeDisc, type BootedDisc } from './boot-disc';
import { testRoms } from './machines';

/** Fire on Aurora Rescue's title: a new game. */
export function startAurora(aurora: BootedDisc): void {
  aurora.input.hold('f', 0.2);
  aurora.input.run(1);
}

/** Aurora's play-through: 150 moves of 0.2 s, half a minute, in two halves. */
export const AURORA_MOVES = 150;
export const AURORA_HALF = AURORA_MOVES / 2;
const MOVE_SECONDS = 0.2;

/**
 * The keys held for each move: random arrows, firing most of the time. The
 * same for every run (a fixed seed), so that the second half goes on from
 * where the first one ended.
 */
export function auroraMoves(): CpcKey[][] {
  const keys = [CpcKey.CursorLeft, CpcKey.CursorRight, CpcKey.CursorUp, CpcKey.CursorDown, CpcKey.Space];
  let seed = 7;
  const random = (): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  return Array.from({ length: AURORA_MOVES }, () => {
    const down = keys.filter(() => random() < 0.35);
    if (random() < 0.7) down.push(CpcKey.Space);
    return down;
  });
}

/**
 * Plays Aurora's moves from `from` up to `to` (not included), calling `after`
 * after each; returns the game updates counted on the way.
 */
export function playAurora(
  aurora: BootedDisc,
  from: number,
  to: number,
  after = (): void => undefined,
): number {
  const moves = auroraMoves();
  const ram = aurora.cpc.memory.ram;
  const ticks = aurora.symbol('ticks');
  let updates = 0;
  for (let move = from; move < to; move++) {
    const before = ram[ticks];
    aurora.input.hold(moves[move], MOVE_SECONDS);
    updates += (ram[ticks] - before + 256) & 255;
    after();
  }
  return updates;
}

/** From Aurora's title: a second, a new game, then the first half of the play-through. */
export function auroraFirstHalf(aurora: BootedDisc, after?: () => void): number {
  aurora.input.run(1);
  startAurora(aurora);
  return playAurora(aurora, 0, AURORA_HALF, after);
}

/** A snapshot of Aurora where the first half of the play-through ends. */
export async function auroraHalfway(title: Uint8Array): Promise<Uint8Array> {
  const aurora = (await resumeDisc('aurora', title))();
  auroraFirstHalf(aurora);
  return saveSnapshot(aurora.cpc);
}

const bloblins = buildGame();
/** A symbol of Bloblins' build. */
export function bloblinsSymbol(name: string): number {
  const value = bloblins.symbols.get(name.toUpperCase());
  if (value === undefined) throw new Error(`No symbol ${name}`);
  return value;
}

/** Bloblins resumed from a snapshot in a new machine, which draws no picture: no test looks at it. */
export function resumeBloblins(snapshot: Uint8Array): Cpc {
  const cpc = nodeCpc6128({}, testRoms());
  cpc.video.drawsPicture = false;
  loadSnapshot(cpc, snapshot);
  return cpc;
}

/** Presses a key for a tenth of a second, then lets the game see it go. */
export function press(cpc: Cpc, key: CpcKey): void {
  cpc.keyboard.press(key);
  cpc.run(CPU_CLOCK / 10);
  cpc.keyboard.release(key);
  cpc.run(CPU_CLOCK / 2);
}

/** From the title: fire for the level's card, which builds the level, then fire to play it. */
export function startLevel(cpc: Cpc): void {
  press(cpc, CpcKey.Space);
  cpc.run(2 * CPU_CLOCK);
  press(cpc, CpcKey.Space);
}

/** Seconds of level 1, played with its solution at the player's speed, in the first half (it lasts about 30). */
export const BLOBLINS_HALF_SECONDS = 15;

/** From Bloblins' title: level 1 started with its recorded solution, at the speed the player sees. */
export function bloblinsLevel1(title: Uint8Array): Cpc {
  const cpc = resumeBloblins(title);
  cpc.memory.ram.set(replayBytes(SOLUTIONS[0]), bloblinsSymbol('replay_buf'));
  startLevel(cpc);
  return cpc;
}

/** A snapshot of Bloblins where the first half of level 1 at the player's speed ends. */
export function bloblinsHalfway(title: Uint8Array): Uint8Array {
  const cpc = bloblinsLevel1(title);
  cpc.run(BLOBLINS_HALF_SECONDS * CPU_CLOCK);
  return saveSnapshot(cpc);
}
