/**
 * The keys of the on-screen keyboard. Key names are the CPC's own and are not
 * translated; the keys that show an arrow have a translated accessible name.
 */
import { CpcKey, charToCpc } from '../cpc/keyboard';
import type { MessageKey } from '../i18n/en';
import type { IconName } from './icons';

/** The two faces of the on-screen keyboard. */
export type TouchPanel = 'keys' | 'joystick';

/** A key of the on-screen keyboard. */
export interface TouchKey {
  /** What the key shows: the CPC's name or character. */
  readonly label: string;
  /** What it types with SHIFT, shown small above the label. */
  readonly shifted?: string;
  /** The CPC key pressed, or the other panel for the key that switches. */
  readonly key: CpcKey | TouchPanel;
  /** Its width in key widths (1 when not given). */
  readonly width?: number;
  /** A translated accessible name, for keys that show a symbol. */
  readonly name?: MessageKey;
  /** An icon shown in place of the label. */
  readonly icon?: IconName;
}

const key = (label: string, cpc: CpcKey, more: Partial<TouchKey> = {}): TouchKey => ({
  label,
  key: cpc,
  ...more,
});

/** The digits with what SHIFT types on them, from 1 to 0 (UK CPC 6128 keyboard). */
const DIGITS: readonly (readonly [string, CpcKey, string])[] = [
  ['1', CpcKey.K1, '!'],
  ['2', CpcKey.K2, '"'],
  ['3', CpcKey.K3, '#'],
  ['4', CpcKey.K4, '$'],
  ['5', CpcKey.K5, '%'],
  ['6', CpcKey.K6, '&'],
  ['7', CpcKey.K7, "'"],
  ['8', CpcKey.K8, '('],
  ['9', CpcKey.K9, ')'],
  ['0', CpcKey.K0, '_'],
];

/** The letter keys of a row, given as 'Q W E…'. charToCpc knows each letter's key. */
const letters = (row: string): TouchKey[] =>
  row.split(' ').map((letter) => {
    const stroke = charToCpc(letter.toLowerCase());
    if (!stroke) throw new Error(`No CPC key for ${letter}`);
    return key(letter, stroke.key);
  });

/**
 * The keyboard face: the main block of the CPC 6128, enough to type BASIC
 * (RUN"GAME, CAT, LIST), with the cursor keys and COPY.
 */
export const KEY_ROWS: readonly (readonly TouchKey[])[] = [
  [
    key('ESC', CpcKey.Esc),
    ...DIGITS.map(([label, cpc, shifted]) => key(label, cpc, { shifted })),
    key('-', CpcKey.Minus, { shifted: '=' }),
    key('DEL', CpcKey.Del),
  ],
  [key('TAB', CpcKey.Tab), ...letters('Q W E R T Y U I O P'), key('@', CpcKey.At, { shifted: '|' })],
  [
    key('CAPS', CpcKey.CapsLock, { width: 1.5 }),
    ...letters('A S D F G H J K L'),
    key(':', CpcKey.Colon, { shifted: '*' }),
    key(';', CpcKey.Semicolon, { shifted: '+' }),
    key('RETURN', CpcKey.Return, { width: 2 }),
  ],
  [
    key('SHIFT', CpcKey.Shift, { width: 1.5 }),
    ...letters('Z X C V B N M'),
    key(',', CpcKey.Comma, { shifted: '<' }),
    key('.', CpcKey.Dot, { shifted: '>' }),
    key('/', CpcKey.Slash, { shifted: '?' }),
    key('↑', CpcKey.CursorUp, { name: 'touch.cursorUp' }),
  ],
  [
    { label: '', icon: 'joystick', key: 'joystick', width: 1.5, name: 'touch.showJoystick' },
    key('CTRL', CpcKey.Control, { width: 1.5 }),
    key('COPY', CpcKey.Copy, { width: 1.5 }),
    key('SPACE', CpcKey.Space, { width: 4 }),
    key('←', CpcKey.CursorLeft, { name: 'touch.cursorLeft' }),
    key('↓', CpcKey.CursorDown, { name: 'touch.cursorDown' }),
    key('→', CpcKey.CursorRight, { name: 'touch.cursorRight' }),
  ],
];

/**
 * The joystick face, for games: joystick 0 (line 9 of the matrix) with both
 * fire buttons, and SPACE and RETURN that many games ask for. One row, so the
 * picture keeps most of the screen.
 */
export const JOYSTICK_ROWS: readonly (readonly TouchKey[])[] = [
  [
    { label: 'ABC', key: 'keys', name: 'touch.showKeys' },
    key('◀', CpcKey.JoyLeft, { name: 'touch.joyLeft', width: 1.5 }),
    key('▲', CpcKey.JoyUp, { name: 'touch.joyUp', width: 1.5 }),
    key('▼', CpcKey.JoyDown, { name: 'touch.joyDown', width: 1.5 }),
    key('▶', CpcKey.JoyRight, { name: 'touch.joyRight', width: 1.5 }),
    key('SPACE', CpcKey.Space, { width: 1.5 }),
    key('RETURN', CpcKey.Return, { width: 1.5 }),
    key('FIRE 2', CpcKey.JoyFire2, { name: 'touch.fire2', width: 1.5 }),
    key('FIRE 1', CpcKey.JoyFire1, { name: 'touch.fire1', width: 1.5 }),
  ],
];

/** The rows of a face. */
export function touchRows(panel: TouchPanel): readonly (readonly TouchKey[])[] {
  return panel === 'keys' ? KEY_ROWS : JOYSTICK_ROWS;
}
