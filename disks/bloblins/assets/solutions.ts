/**
 * A recorded solution for each level: what the player does, update by
 * update. The tests write a solution into the game's replay buffer and
 * check that the level is won; the game plays the moves as if the player
 * pointed and pressed fire (src/game.asm, replay_tick).
 *
 * A move: the level's update it happens on, the pointer's column and line,
 * and the role chosen before fire is pressed there (or a rate to set).
 */
import { ROLES, type Role } from './levels';

export type Move = { at: number; x: number; y: number; role: Role } | { at: number; rate: number };

/** The bar's first role button, and the replay's "set the rate" button (src/main.asm). */
const BUTTON_ROLES = 2;
const REPLAY_RATE = 12;
export const REPLAY_ENTRIES = 128;

/** The moves as the replay buffer holds them: update (2 bytes), column, line, button; &FFFF ends. */
export function replayBytes(moves: readonly Move[]): Uint8Array {
  if (moves.length > REPLAY_ENTRIES) throw new Error('Too many moves');
  const out: number[] = [];
  let last = -1;
  for (const m of moves) {
    if (m.at < last) throw new Error(`Moves out of order at update ${m.at}`);
    last = m.at;
    if ('rate' in m) out.push(m.at & 0xff, m.at >> 8, m.rate, 0, REPLAY_RATE);
    else out.push(m.at & 0xff, m.at >> 8, m.x, m.y, BUTTON_ROLES + ROLES.indexOf(m.role));
  }
  out.push(0xff, 0xff);
  return new Uint8Array(out);
}

/** The same role given at the same place every STEP updates, COUNT times: one for each blob dropped. */
export function every(at: number, step: number, count: number, x: number, y: number, role: Role): Move[] {
  return Array.from({ length: count }, (_, i) => ({ at: at + i * step, x, y, role }));
}

/** The solutions, level by level. */
export const SOLUTIONS: Move[][] = [
  // 1. Melt the way: a melter through the thin floor, and everyone follows.
  [{ at: 188, x: 101, y: 60, role: 'melter' }],
  // 2. Jelly bridge: a stretcher at the edge of the pit.
  [{ at: 100, x: 57, y: 108, role: 'stretcher' }],
  // 3. Turn around: a bouncer in front of the syrup.
  [{ at: 45, x: 72, y: 108, role: 'bouncer' }],
  // 4. Squeeze through: a squeezer tunnels the soft wall.
  [{ at: 100, x: 60, y: 108, role: 'squeezer' }],
  // 5. Break the floor: a splitter blasts a hole in the soft floor.
  [{ at: 40, x: 38, y: 68, role: 'splitter' }],
  // 6. Up the wall: each blob made sticky as it lands.
  every(40, 38, 10, 30, 108, 'sticky'),
  // 7. Soft landing: each blob given a bubble on the shelf.
  every(32, 38, 10, 21, 36, 'bubble'),
  // 8. Bridge and melt: a bridge to the far shelf, then a melter down to the pot.
  [
    { at: 80, x: 48, y: 68, role: 'stretcher' },
    { at: 231, x: 110, y: 68, role: 'melter' },
  ],
  // 9. Climb and float: each blob made sticky, then given a bubble, as it lands.
  Array.from({ length: 8 }, (_, i) => [
    { at: 38 + 33 * i, x: 25, y: 108, role: 'sticky' as const },
    { at: 40 + 33 * i, x: 26, y: 108, role: 'bubble' as const },
  ]).flat(),
  // 10. The long way: a bouncer before the syrup, a squeezer through the wall, a bridge.
  [
    { at: 36, x: 48, y: 108, role: 'bouncer' },
    { at: 70, x: 55, y: 108, role: 'squeezer' },
    { at: 186, x: 91, y: 108, role: 'stretcher' },
  ],
];
