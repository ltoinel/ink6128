/**
 * The 5 x 7 font of the engine of disks/lib/asm (the letters of Neon Heat and
 * Aurora Rescue), for text.asm and for pictures a game draws with it. Each
 * glyph is 7 rows of 5 characters ("#" is lit), rows split by "|".
 */
import { dbLines } from './tables';

/** The glyphs of the font, by character. */
export const GLYPHS: Readonly<Record<string, string>> = {
  ' ': '.....|.....|.....|.....|.....|.....|.....',
  A: '.###.|#...#|#...#|#####|#...#|#...#|#...#',
  B: '####.|#...#|#...#|####.|#...#|#...#|####.',
  C: '.###.|#...#|#....|#....|#....|#...#|.###.',
  D: '####.|#...#|#...#|#...#|#...#|#...#|####.',
  E: '#####|#....|#....|####.|#....|#....|#####',
  F: '#####|#....|#....|####.|#....|#....|#....',
  G: '.###.|#...#|#....|#.###|#...#|#...#|.####',
  H: '#...#|#...#|#...#|#####|#...#|#...#|#...#',
  I: '.###.|..#..|..#..|..#..|..#..|..#..|.###.',
  J: '..###|...#.|...#.|...#.|...#.|#..#.|.##..',
  K: '#...#|#..#.|#.#..|##...|#.#..|#..#.|#...#',
  L: '#....|#....|#....|#....|#....|#....|#####',
  M: '#...#|##.##|#.#.#|#.#.#|#...#|#...#|#...#',
  N: '#...#|##..#|#.#.#|#..##|#...#|#...#|#...#',
  O: '.###.|#...#|#...#|#...#|#...#|#...#|.###.',
  P: '####.|#...#|#...#|####.|#....|#....|#....',
  Q: '.###.|#...#|#...#|#...#|#.#.#|#..#.|.##.#',
  R: '####.|#...#|#...#|####.|#.#..|#..#.|#...#',
  S: '.####|#....|#....|.###.|....#|....#|####.',
  T: '#####|..#..|..#..|..#..|..#..|..#..|..#..',
  U: '#...#|#...#|#...#|#...#|#...#|#...#|.###.',
  V: '#...#|#...#|#...#|#...#|#...#|.#.#.|..#..',
  W: '#...#|#...#|#...#|#.#.#|#.#.#|#.#.#|.#.#.',
  X: '#...#|#...#|.#.#.|..#..|.#.#.|#...#|#...#',
  Y: '#...#|#...#|.#.#.|..#..|..#..|..#..|..#..',
  Z: '#####|....#|...#.|..#..|.#...|#....|#####',
  0: '.###.|#...#|#..##|#.#.#|##..#|#...#|.###.',
  1: '..#..|.##..|..#..|..#..|..#..|..#..|.###.',
  2: '.###.|#...#|....#|...#.|..#..|.#...|#####',
  3: '####.|....#|....#|.###.|....#|....#|####.',
  4: '...#.|..##.|.#.#.|#..#.|#####|...#.|...#.',
  5: '#####|#....|####.|....#|....#|#...#|.###.',
  6: '.###.|#....|#....|####.|#...#|#...#|.###.',
  7: '#####|....#|...#.|..#..|.#...|.#...|.#...',
  8: '.###.|#...#|#...#|.###.|#...#|#...#|.###.',
  9: '.###.|#...#|#...#|.####|....#|....#|.###.',
  '.': '.....|.....|.....|.....|.....|.##..|.##..',
  ',': '.....|.....|.....|.....|.##..|..#..|.#...',
  ':': '.....|.##..|.##..|.....|.##..|.##..|.....',
  '!': '..#..|..#..|..#..|..#..|..#..|.....|..#..',
  '?': '.###.|#...#|....#|...#.|..#..|.....|..#..',
  "'": '..#..|..#..|.#...|.....|.....|.....|.....',
  '-': '.....|.....|.....|.###.|.....|.....|.....',
  '+': '.....|..#..|..#..|#####|..#..|..#..|.....',
  '/': '....#|....#|...#.|..#..|.#...|#....|#....',
  $: '..#..|.####|#.#..|.###.|..#.#|####.|..#..',
  '(': '...#.|..#..|.#...|.#...|.#...|..#..|...#.',
  ')': '.#...|..#..|...#.|...#.|...#.|..#..|.#...',
  '*': '..#..|..#..|#####|.###.|.#.#.|#...#|.....',
  '^': '..#..|.###.|#.#.#|..#..|..#..|..#..|.....',
  _: '.....|..#..|..#..|..#..|#.#.#|.###.|..#..',
  '<': '.....|..#..|.#...|#####|.#...|..#..|.....',
  '>': '.....|..#..|...#.|#####|...#.|..#..|.....',
  '[': '####.|##...|#.#..|#..#.|....#|.....|.....',
  ']': '.####|...##|..#.#|.#..#|#....|.....|.....',
  '{': '#....|.#..#|..#.#|...##|.####|.....|.....',
  '}': '....#|#..#.|#.#..|##...|####.|.....|.....',
  '=': '.....|#####|#####|#####|#####|#####|.....',
  '#': '.....|#####|#...#|#...#|#...#|#####|.....',
};

/** Rows of a glyph: 7 numbers, bit 4 is the leftmost pixel; a blank for a character without one. */
export function glyph(ch: string, glyphs: Readonly<Record<string, string>> = GLYPHS): number[] {
  const g = glyphs[ch] as string | undefined;
  if (g === undefined) return [0, 0, 0, 0, 0, 0, 0];
  return g.split('|').map((row) => [...row].reduce((v, c) => (v << 1) | (c === '#' ? 1 : 0), 0));
}

/** The first and last characters of the font: text is plain ASCII in the source. */
export const FIRST_CHAR = 32;
export const LAST_CHAR = 95;
/** A character is 3 mode 0 bytes wide (5 pixels and a space) and 7 lines high. */
export const CHAR_BYTES = 3;
export const CHAR_LINES = 7;

/**
 * The font as mode 0 bytes, CHAR_BYTES x CHAR_LINES a character: a lit pixel
 * has all four bits of its pen set (pen 15), so text.asm ANDs each byte with
 * a colour to write it in any pen.
 */
export function fontBinary(glyphs: Readonly<Record<string, string>> = GLYPHS): Uint8Array {
  const LEFT = 0xaa; // the bits of the left pixel of a mode 0 byte (7, 5, 3, 1)
  const RIGHT = 0x55;
  const out: number[] = [];
  for (let code = FIRST_CHAR; code <= LAST_CHAR; code++) {
    for (const row of glyph(String.fromCharCode(code), glyphs)) {
      const pixels = row << 1; // 6 pixels, bit 5 leftmost
      for (let b = 0; b < CHAR_BYTES; b++) {
        const left = (pixels >> (5 - 2 * b)) & 1;
        const right = (pixels >> (4 - 2 * b)) & 1;
        out.push((left ? LEFT : 0) | (right ? RIGHT : 0));
      }
    }
  }
  return new Uint8Array(out);
}

/** The constants text.asm needs: FONT_FIRST and FONT_COUNT. */
export const FONT_CONSTANTS = { FONT_FIRST: FIRST_CHAR, FONT_COUNT: LAST_CHAR - FIRST_CHAR + 1 } as const;

/** The font as source, labelled `font` as text.asm reads it. */
export function fontAsm(glyphs: Readonly<Record<string, string>> = GLYPHS): string[] {
  return ['font:', ...dbLines(fontBinary(glyphs))];
}
