/**
 * A game's controls for input.asm, the engine's keyboard and joystick: the
 * keys of each control become INPUT_<NAME> (a bit of (input)) and the key
 * table read_input walks, laid out for speed: one entry for each keyboard
 * line the game uses, with the control of each of its 8 keys.
 */
import { CpcKey } from '../../src/cpc/keyboard';
import { constantName, dbLines } from './tables';

/** A control's keys: CPC keys, numbered line * 8 + bit as the firmware does. */
export type Controls = Readonly<Record<string, readonly CpcKey[]>>;

/** The keyboard has 10 lines of 8 keys; line 9 also carries the first joystick. */
const LINES = 10;
const KEYS_A_LINE = 8;
/** PPI port C: bits 0-3 the keyboard line, bits 6-7 = 01 the PSG in read mode. */
const PSG_READ = 0x40;
/** The end of the key table. */
const END = 0;
/** An entry: port C value, keys read, mask of the game's keys, then the controls of keys 0-7. */
export const KEY_ENTRY = 3 + KEYS_A_LINE;

/** INPUT_<NAME> for each control, in order: 1, 2, 4... (8 at most). */
export function inputConstants(controls: Controls): Record<string, number> {
  const names = Object.keys(controls);
  if (names.length > 8) throw new Error(`${names.length} controls: (input) holds 8`);
  return Object.fromEntries(names.map((name, i) => [`INPUT_${constantName(name)}`, 1 << i]));
}

/**
 * The key table as source, labelled `key_table`. read_input writes the keys
 * it reads into it: include it with the game's variables, not its constant
 * data.
 */
export function keyTableAsm(controls: Controls): string[] {
  const bits = Object.values(inputConstants(controls));
  const lines = Array.from({ length: LINES }, () => ({
    mask: 0,
    controls: new Array<number>(KEYS_A_LINE).fill(0),
  }));
  Object.values(controls).forEach((keys, i) => {
    for (const cpcKey of keys) {
      const key: number = cpcKey;
      if (!Number.isInteger(key) || key < 0 || key >= LINES * KEYS_A_LINE) throw new Error(`No key ${key}`);
      const line = lines[key >> 3];
      line.mask |= 1 << (key & 7);
      line.controls[key & 7] |= bits[i];
    }
  });
  const out = ['key_table:'];
  lines.forEach((line, n) => {
    if (line.mask) out.push(...dbLines([PSG_READ | n, 0xff, line.mask, ...line.controls]));
  });
  out.push(`        db ${END}`);
  return out;
}

/** The cursor keys and the joystick's directions, for the controls up, down, left and right. */
export const ARROWS = {
  up: [CpcKey.CursorUp, CpcKey.JoyUp],
  down: [CpcKey.CursorDown, CpcKey.JoyDown],
  left: [CpcKey.CursorLeft, CpcKey.JoyLeft],
  right: [CpcKey.CursorRight, CpcKey.JoyRight],
} as const satisfies Controls;
