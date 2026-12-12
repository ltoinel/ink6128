/**
 * Tables and assembly source for the game engine of disks/lib/asm: the
 * screen's line table, and the lines of DB, DW and EQU a build writes into
 * the generated files it includes.
 */

/** Bytes in a line of the standard mode 0 screen (CRTC R1 = 40 words). */
export const SCREEN_BYTES = 80;
/** Lines of the standard screen (CRTC R6 = 25 character rows of 8 lines). */
export const SCREEN_LINES = 200;
/** The CRTC lays the 8 lines of a character row &800 bytes apart (R9 = 7). */
const LINE_STEP = 0x800;

/**
 * Offset of each line in a 16K screen: a character row every `bytesPerLine`
 * bytes, the 8 lines of a row &800 apart. screen.asm and text.asm read it as
 * `line_table`.
 */
export function lineTable(lines = SCREEN_LINES, bytesPerLine = SCREEN_BYTES): number[] {
  return Array.from({ length: lines }, (_, y) => (y >> 3) * bytesPerLine + (y & 7) * LINE_STEP);
}

/** Bytes as lines of `db`, `per` on each. */
export function dbLines(bytes: ArrayLike<number>, per = 16): string[] {
  const all = Array.from(bytes);
  const out: string[] = [];
  for (let i = 0; i < all.length; i += per) out.push(`        db ${all.slice(i, i + per).join(',')}`);
  return out;
}

/** Words as lines of `dw`, `per` on each. */
export function dwLines(words: ArrayLike<number>, per = 8): string[] {
  const all = Array.from(words);
  const out: string[] = [];
  for (let i = 0; i < all.length; i += per) out.push(`        dw ${all.slice(i, i + per).join(',')}`);
  return out;
}

/** Constants as lines of `equ`. */
export function equLines(constants: Readonly<Record<string, number>>): string[] {
  return Object.entries(constants).map(([name, value]) => `${name.padEnd(16)} equ ${value}`);
}

/** A name in camel case as an assembler constant: brightGreen → BRIGHT_GREEN. */
export const constantName = (name: string): string => name.replace(/[A-Z]/g, (c) => `_${c}`).toUpperCase();

/** The line table as a labelled block of source. */
export function lineTableAsm(label = 'line_table'): string[] {
  return [`${label}:`, ...dwLines(lineTable())];
}
