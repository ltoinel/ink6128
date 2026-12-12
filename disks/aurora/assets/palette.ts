/**
 * The game's 16 pens, on the engine's palette (disks/lib/palette.ts), and PNG
 * pictures in those pens. A night sky lit by an aurora: greens and cyans, a
 * little mauve, warm colours for the ground and the raiders' fire.
 */
import { palette, penPng as enginePenPng } from '../../lib/palette';

export { encodeRow, mode0Byte } from '../../lib/palette';

/** Pen name → firmware colour (0-26), in pen order. */
export const PENS = {
  black: 0,
  blue: 1,
  brightBlue: 2,
  mauve: 5,
  magenta: 8, // bright magenta
  red: 6, // bright red
  orange: 15,
  yellow: 24, // bright yellow
  green: 9,
  brightGreen: 18,
  seaGreen: 19,
  cyan: 20, // bright cyan
  sky: 11, // sky blue
  grey: 13,
  white: 26,
  pink: 16,
} as const;

/** The game's pens: their numbers, names and Gate Array colours. */
export const PALETTE = palette(PENS);
export type PenName = keyof typeof PENS;
export const PEN_NAMES = PALETTE.names;
/** Pen number of each name. */
export const PEN = PALETTE.pen;
/** Gate Array colour values (&40 + hardware number) of the 16 pens. */
export const GATE_ARRAY_COLOURS = PALETTE.gateArray;

/** One character per pen, to draw sprites as text. */
const PEN_CHAR_NAMES: Record<string, PenName> = {
  '.': 'black',
  B: 'blue',
  b: 'brightBlue',
  v: 'mauve',
  m: 'magenta',
  r: 'red',
  o: 'orange',
  y: 'yellow',
  g: 'green',
  G: 'brightGreen',
  s: 'seaGreen',
  c: 'cyan',
  k: 'sky',
  x: 'grey',
  w: 'white',
  p: 'pink',
};

/** The pen number of each character of a sprite drawn as text. */
export const PEN_CHARS = Object.fromEntries(
  Object.entries(PEN_CHAR_NAMES).map(([ch, name]) => [ch, PEN[name]]),
);

/** A picture in the game's pens as PNG, mode 0 pixels twice as wide as high, then scaled. */
export const penPng = (
  width: number,
  height: number,
  pen: (x: number, y: number) => number,
  scale = 2,
): Buffer => enginePenPng(PALETTE, width, height, pen, scale);
