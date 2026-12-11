/**
 * The levels, read from the text maps of assets/levels/: a header of
 * "key: value" lines, a line of dashes, then the map, 40 characters by 40
 * lines, a character for a cell of 4 pixels by 4 lines.
 *
 * Map characters: "." air, "#" earth, "/" "\" earth slopes rising to the
 * right and to the left, "F" "7" earth with its top-left or top-right half,
 * "=" steel (hard), "~" hot syrup, "j" jelly (soft), "J" where the blobs
 * drop from the jar, "P" the pot (on the ground).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MAP_COLS = 40;
export const MAP_ROWS = 40;
export const CELL_W = 4;
export const CELL_H = 4;
export const MAX_BLOBS = 40;
export const CODE_LENGTH = 5;

/** The roles, in the order of the bar (and of the ROLE_ constants). */
export const ROLES = ['bouncer', 'stretcher', 'sticky', 'bubble', 'melter', 'squeezer', 'splitter'] as const;
export type Role = (typeof ROLES)[number];

/** Cell kinds: their map character, in the order of the game's kind table. */
export const KINDS = ['.', '#', '/', '\\', 'F', '7', '=', '~', 'j'] as const;

export interface Level {
  file: string;
  name: string;
  code: string;
  blobs: number;
  need: number;
  minutes: number;
  rate: number;
  dir: 1 | -1;
  stock: Record<Role, number>;
  /** Kinds of the cells, row by row. */
  cells: number[];
  jar: { x: number; y: number };
  pot: { x: number; y: number };
}

const LEVELS_DIR = fileURLToPath(new URL('./levels/', import.meta.url));

export function parseLevel(text: string, file = 'level'): Level {
  const parts = text.split(/^-{3,}\s*$/m);
  if (parts.length < 2) throw new Error(`${file}: no line of dashes before the map`);
  const [head, map] = parts;
  const fields = new Map<string, string>();
  for (const line of head.split('\n')) {
    const m = /^\s*([a-z]+)\s*:\s*(.*?)\s*$/.exec(line);
    if (m) fields.set(m[1], m[2]);
  }
  const field = (key: string): string => {
    const value = fields.get(key);
    if (value === undefined) throw new Error(`${file}: no ${key}`);
    return value;
  };
  const number = (key: string, min: number, max: number): number => {
    const n = Number(field(key));
    if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${file}: ${key} must be ${min}-${max}`);
    return n;
  };
  const stock = Object.fromEntries(ROLES.map((r) => [r, 0])) as Record<Role, number>;
  for (const part of (fields.get('roles') ?? '').split(',')) {
    const m = /^\s*([a-z]+)\s+(\d+)\s*$/.exec(part);
    if (!m) {
      if (part.trim()) throw new Error(`${file}: bad role "${part}"`);
      continue;
    }
    if (!(ROLES as readonly string[]).includes(m[1])) throw new Error(`${file}: unknown role ${m[1]}`);
    const n = Number(m[2]);
    if (n > 99) throw new Error(`${file}: at most 99 ${m[1]}`);
    stock[m[1] as Role] = n;
  }
  const rows = map.split('\n').filter((r) => r.trim() !== '');
  if (rows.length !== MAP_ROWS) throw new Error(`${file}: the map has ${rows.length} lines, not ${MAP_ROWS}`);
  const cells: number[] = [];
  let jar: Level['jar'] | undefined;
  let pot: Level['pot'] | undefined;
  rows.forEach((row, r) => {
    if (row.length !== MAP_COLS) throw new Error(`${file}: map line ${r + 1} is ${row.length} wide`);
    [...row].forEach((ch, c) => {
      if (ch === 'J' || ch === 'P') {
        const at = { x: c * CELL_W + 2, y: r * CELL_H + CELL_H - 1 };
        if (ch === 'J') {
          if (jar) throw new Error(`${file}: two jars`);
          jar = at;
        } else {
          if (pot) throw new Error(`${file}: two pots`);
          pot = at;
        }
        cells.push(0);
        return;
      }
      const kind = (KINDS as readonly string[]).indexOf(ch);
      if (kind < 0) throw new Error(`${file}: unknown map character "${ch}" on line ${r + 1}`);
      cells.push(kind);
    });
  });
  if (!jar || !pot) throw new Error(`${file}: a map needs a jar J and a pot P`);
  if (jar.y < 23) throw new Error(`${file}: the jar must be at least 5 cells down`);
  const below = cells[((pot.y + 1) / CELL_H) * MAP_COLS + (pot.x - 2) / CELL_W] as number | undefined;
  if (below === undefined || below === 0 || below === 7)
    throw new Error(`${file}: the pot must stand on ground`);
  const code = field('code');
  if (!new RegExp(`^[A-Z]{${CODE_LENGTH}}$`).test(code))
    throw new Error(`${file}: a code is ${CODE_LENGTH} capitals`);
  const name = field('name');
  if (!/^[A-Z0-9 !'-]{1,16}$/.test(name)) throw new Error(`${file}: a name is 1-16 capitals`);
  const dir = field('dir');
  if (dir !== 'left' && dir !== 'right') throw new Error(`${file}: dir is left or right`);
  const level: Level = {
    file,
    name,
    code,
    blobs: number('blobs', 1, MAX_BLOBS),
    need: number('need', 1, MAX_BLOBS),
    minutes: number('minutes', 1, 9),
    rate: number('rate', 1, 99),
    dir: dir === 'right' ? 1 : -1,
    stock,
    cells,
    jar,
    pot,
  };
  if (level.need > level.blobs) throw new Error(`${file}: needs more blobs than it has`);
  return level;
}

/** Every level, in the order of their file names. */
export function allLevels(): Level[] {
  const files = readdirSync(LEVELS_DIR)
    .filter((f) => f.endsWith('.txt'))
    .sort();
  const levels = files.map((f) => parseLevel(readFileSync(join(LEVELS_DIR, f), 'utf8'), f));
  const codes = new Set(levels.map((l) => l.code));
  if (codes.size !== levels.length) throw new Error('Two levels share a code');
  return levels;
}

/** The cells packed in runs: a byte of kind * 16 + run - 1, runs of up to 16. */
export function packCells(cells: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < cells.length;) {
    let run = 1;
    while (run < 16 && i + run < cells.length && cells[i + run] === cells[i]) run++;
    out.push(cells[i] * 16 + run - 1);
    i += run;
  }
  return out;
}

export function unpackCells(bytes: readonly number[]): number[] {
  return bytes.flatMap((b) => Array.from({ length: (b & 15) + 1 }, () => b >> 4));
}

/** Byte offsets of a level record (the L_ constants of the game). */
export const LEVEL_RECORD = {
  L_TOTAL: 0,
  L_NEED: 1,
  L_MINUTES: 2,
  L_RATE: 3,
  L_DIR: 4,
  L_JAR_X: 5,
  L_JAR_Y: 6,
  L_POT_X: 7,
  L_POT_Y: 8,
  L_STOCK: 9,
  L_MAP: 16,
  L_NAME: 18,
  L_PASS: 20,
  L_SIZE: 25,
};

/** The levels as assembly: the records and the names (the maps are in bank 5: levelMapsAsm). */
export function levelsAsm(levels: readonly Level[]): string {
  const out = ['; Generated by disks/bloblins/assets/levels.ts', 'levels:'];
  levels.forEach((l, i) => {
    out.push(
      `        db ${[l.blobs, l.need, l.minutes, l.rate, l.dir & 0xff, l.jar.x, l.jar.y, l.pot.x, l.pot.y].join(',')}`,
      `        db ${ROLES.map((r) => l.stock[r]).join(',')}`,
      `        dw level_map${i},level_name${i}`,
      `        db "${l.code}"`,
    );
  });
  levels.forEach((l, i) => out.push(`level_name${i}:`, `        db "${l.name}",0`));
  return out.join('\n') + '\n';
}

/** The levels' packed maps as assembly (in bank 5). */
export function levelMapsAsm(levels: readonly Level[]): string {
  const out = ['; Generated by disks/bloblins/assets/levels.ts'];
  levels.forEach((l, i) => {
    out.push(`level_map${i}:`);
    const packed = packCells(l.cells);
    for (let j = 0; j < packed.length; j += 20) out.push(`        db ${packed.slice(j, j + 20).join(',')}`);
  });
  return out.join('\n') + '\n';
}
