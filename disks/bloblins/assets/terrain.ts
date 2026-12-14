/**
 * What the game needs to draw and read the ground: the tables that tell,
 * for any mode 0 byte, which of its two pixels are solid, soft, hard or
 * earth; the texture and the shape of each kind of map cell; the stars of
 * the sky; the hole a splitter blasts.
 */
import { FIRST_HARD, FIRST_SOLID, mode0Byte, PEN, PEN_CHARS, pixelPen } from './palette';
import { KINDS } from './levels';

const LEFT = 0xaa;
const RIGHT = 0x55;

/** A 256-byte table: for each byte, the mask of its pixels whose pen passes the test. */
export function pixelTable(test: (pen: number) => boolean): number[] {
  return Array.from(
    { length: 256 },
    (_, b) => (test(pixelPen(b, 0)) ? LEFT : 0) | (test(pixelPen(b, 1)) ? RIGHT : 0),
  );
}

export const PIXEL_TABLES: Record<string, (pen: number) => boolean> = {
  T_SOLID: (p) => p >= FIRST_SOLID,
  T_SOFT: (p) => p >= FIRST_SOLID && p < FIRST_HARD,
  T_HARD: (p) => p >= FIRST_HARD,
  T_EARTH: (p) => p === PEN.earthDark || p === PEN.earth,
};

/**
 * The frosting's thickness: under the line of frosting on the ground's top,
 * each mask in turn lets the earth under the frosting turn light, a line
 * each. A mask a byte column, repeated every DRIP_COLUMNS bytes: &FF both
 * pixels, &AA the left one, &55 the right one. The second line goes all
 * along, the next ones hang in drips. The masks fill the start of a page,
 * right after the pixel tables, so that a column's byte is found with its
 * low byte.
 */
export const DRIP_COLUMNS = 16;
export const DRIP_MASKS: number[][] = [
  [0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff],
  [0xff, 0xaa, 0x00, 0x55, 0xff, 0x00, 0xaa, 0x00, 0x00, 0xff, 0x55, 0x00, 0xaa, 0xff, 0x00, 0x00],
  [0xaa, 0x00, 0x00, 0x55, 0x55, 0x00, 0xaa, 0x00, 0x00, 0xaa, 0x00, 0x00, 0x00, 0x55, 0x00, 0x00],
  [0x00, 0x00, 0x00, 0x55, 0x00, 0x00, 0xaa, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x55, 0x00, 0x00],
  [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xaa, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
];

/** Textures: 8 lines of 8 pixels, repeated over the map. */
const TEXTURES: Record<string, string[]> = {
  // pebbles of dark earth in the orange
  earth: ['oooooooo', 'oeeooooo', 'ooeooooo', 'oooooooo', 'oooooeoo', 'ooooeeoo', 'oooooooo', 'eooooooo'],
  steel: ['kkkkkkks', 'kxxxxxxs', 'kxKxxxxs', 'kxxxxxxs', 'kxxxxxxs', 'kxxxxKxs', 'kxxxxxxs', 'ssssssss'],
  syrup: ['rrrrrrrr', 'rrrrrrrr', 'rrrrrrrr', 'rrrrrrrr', 'rrrrrrrr', 'rrrrrrrr', 'rrrrrrrr', 'rrrrrrrr'],
  jelly: ['bbbbbbbb', 'bbbbbbbb', 'bbbbbbbb', 'bbbbbbbb', 'bbbbbbbb', 'bbbbbbbb', 'bbbbbbbb', 'bbbbbbbb'],
};

/** Shapes: which of a cell's 4 x 4 pixels are filled. */
const SHAPES: Record<string, string[]> = {
  full: ['####', '####', '####', '####'],
  up: ['...#', '..##', '.###', '####'],
  down: ['#...', '##..', '###.', '####'],
  topLeft: ['####', '###.', '##..', '#...'],
  topRight: ['####', '.###', '..##', '...#'],
};

/** Each map kind's texture and shape, in KINDS order (air has none). */
const KIND_LOOK: Record<string, [string, string]> = {
  '#': ['earth', 'full'],
  '/': ['earth', 'up'],
  '\\': ['earth', 'down'],
  F: ['earth', 'topLeft'],
  '7': ['earth', 'topRight'],
  '=': ['steel', 'full'],
  '~': ['syrup', 'full'],
  j: ['jelly', 'full'],
};

export function textureBytes(rows: string[]): number[] {
  return rows.flatMap((row) => {
    const pens = [...row].map((ch) => PEN[PEN_CHARS[ch]]);
    return [0, 2, 4, 6].map((x) => mode0Byte(pens[x], pens[x + 1]));
  });
}

export function shapeBytes(rows: string[]): number[] {
  return rows.flatMap((row) =>
    [0, 2].map((x) => (row[x] === '#' ? LEFT : 0) | (row[x + 1] === '#' ? RIGHT : 0)),
  );
}

/** Stars: column byte, line, byte; a pixel of white or glass blue where the sky is open. */
export function stars(count = 36): [number, number, number][] {
  const out: [number, number, number][] = [];
  let seed = 12345;
  const next = (): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let i = 0; i < count; i++) {
    const x = Math.floor(next() * 160);
    const y = Math.floor(next() * 150);
    const pen = next() < 0.6 ? PEN.white : PEN.glass;
    out.push([x >> 1, y, x & 1 ? mode0Byte(0, pen) : mode0Byte(pen, 0)]);
  }
  return out;
}

/** The splitter's hole: for each line from its middle, the offset and the half width in pixels. */
export function blastRows(rx = 5, ry = 8): [number, number][] {
  const out: [number, number][] = [];
  for (let dy = -ry; dy <= ry; dy++) {
    const half = Math.round(rx * Math.sqrt(1 - (dy / (ry + 0.5)) ** 2));
    if (half > 0) out.push([dy, half]);
  }
  return out;
}

const dbLines = (bytes: readonly number[], per = 16): string[] => {
  const out: string[] = [];
  for (let i = 0; i < bytes.length; i += per) out.push(`        db ${bytes.slice(i, i + per).join(',')}`);
  return out;
};

/** The page-aligned pixel tables, then the kinds, textures, shapes, stars and hole, as assembly. */
export function terrainAsm(): string {
  const out = ['; Generated by disks/bloblins/assets/terrain.ts', '        align 256'];
  for (const [name, test] of Object.entries(PIXEL_TABLES)) out.push(`${name}:`, ...dbLines(pixelTable(test)));
  out.push(
    'drip_masks:',
    ...dbLines(DRIP_MASKS.flat()),
    `DRIP_PASSES equ ${DRIP_MASKS.length}`,
    `DRIP_COLUMNS equ ${DRIP_COLUMNS}`,
  );
  out.push('kind_table:', '        dw 0,0');
  for (const kind of KINDS.slice(1)) {
    const [texture, shape] = KIND_LOOK[kind];
    out.push(`        dw tex_${texture},shape_${shape}`);
  }
  for (const [name, rows] of Object.entries(TEXTURES))
    out.push(`tex_${name}:`, ...dbLines(textureBytes(rows)));
  for (const [name, rows] of Object.entries(SHAPES)) out.push(`shape_${name}:`, ...dbLines(shapeBytes(rows)));
  const starList = stars();
  out.push('star_table:', ...dbLines(starList.flat(), 18), `STAR_COUNT equ ${starList.length}`);
  const blast = blastRows();
  out.push(
    'blast_rows:',
    ...dbLines(blast.flatMap(([dy, half]) => [dy & 0xff, half])),
    `BLAST_LINES equ ${blast.length}`,
  );
  return out.join('\n') + '\n';
}
