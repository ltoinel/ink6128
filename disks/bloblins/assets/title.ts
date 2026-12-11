/**
 * The title picture, on the screen while the game loads and on the title
 * screen: the name in jelly letters over a night sky, and below it a jar
 * dropping blobs onto a frosted hill, a jelly bridge over hot syrup, a blob
 * floating down in its bubble and the pot the blobs walk home to.
 * 160 x 200 mode 0 pixels; the bottom 24 lines stay black for the text the
 * game writes.
 */
import { encodeRow, PEN, PEN_CHARS } from './palette';
import { JAR, POT, STATE_FRAMES, type SpriteArt } from './sprites';

export const TITLE_WIDTH = 160;
export const TITLE_HEIGHT = 200;
const W = TITLE_WIDTH;
const H = TITLE_HEIGHT;
const P = PEN;
/** The lines the game writes the level, the keys and the code on. */
export const TEXT_TOP = 176;

/** Two colours mixed in a 2 x 2 checker, by amount 0-4. */
function dither(x: number, y: number, a: number, b: number, amount: number): number {
  const order = [0, 2, 3, 1];
  return order[(x & 1) + 2 * (y & 1)] < amount ? b : a;
}

/** A repeatable pseudo-random number in [0, 1) for a point. */
function noise(x: number, y: number): number {
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

const frame = (state: string, i = 0): SpriteArt => {
  const found = STATE_FRAMES.find(([s]) => s === state);
  if (!found) throw new Error(`No state ${state}`);
  return found[1][i];
};

/** The logo's letters, 9 rows high: fat strokes two pixels wide. */
const LOGO_LETTERS: Record<string, string[]> = {
  B: ['#####.', '######', '##..##', '#####.', '#####.', '##..##', '##..##', '######', '#####.'],
  L: ['##....', '##....', '##....', '##....', '##....', '##....', '##....', '######', '######'],
  O: ['.####.', '######', '##..##', '##..##', '##..##', '##..##', '##..##', '######', '.####.'],
  I: ['##', '##', '##', '##', '##', '##', '##', '##', '##'],
  N: ['##..##', '###.##', '######', '######', '##.###', '##..##', '##..##', '##..##', '##..##'],
  S: ['.#####', '######', '##....', '#####.', '.#####', '....##', '....##', '######', '#####.'],
};

export function titlePens(): Uint8Array {
  const pens = new Uint8Array(W * H);
  const set = (x: number, y: number, pen: number): void => {
    if (x >= 0 && y >= 0 && x < W && y < TEXT_TOP) pens[y * W + x] = pen;
  };
  const get = (x: number, y: number): number => (x >= 0 && y >= 0 && x < W && y < H ? pens[y * W + x] : 0);
  /** Stamps a sprite with its top-left at x, y, each pixel scale x scale. */
  const stamp = (art: SpriteArt, x: number, y: number, scale = 1, flip = false): void => {
    art.rows.forEach((row, ry) => {
      [...(flip ? [...row].reverse().join('') : row)].forEach((ch, rx) => {
        if (ch === '.') return;
        const pen = ch === '_' ? 0 : P[PEN_CHARS[ch]];
        for (let sy = 0; sy < scale; sy++)
          for (let sx = 0; sx < scale; sx++) set(x + rx * scale + sx, y + ry * scale + sy, pen);
      });
    });
  };

  // The night: black, a little blue towards the hills, stars.
  for (let y = 0; y < TEXT_TOP; y++)
    for (let x = 0; x < W; x++) {
      set(
        x,
        y,
        y > 96 ? dither(x, y, P.black, P.steelDark, Math.min(2, Math.floor((y - 96) / 12))) : P.black,
      );
      const star = noise(x, y);
      if (y < 110 && star > 0.993) set(x, y, P.white);
      else if (y < 110 && star > 0.986) set(x, y, P.glass);
    }

  // The hill: rolling ground, frosted on top, with a gap of hot syrup the
  // bridge crosses.
  const GAP = [62, 84];
  const ground = (x: number): number =>
    Math.round(136 + 7 * Math.sin(x * 0.045 + 0.6) + 3 * Math.sin(x * 0.13));
  for (let x = 0; x < W; x++) {
    const top = ground(x);
    const inGap = x >= GAP[0] && x < GAP[1];
    if (inGap) {
      for (let y = 158; y < TEXT_TOP; y++) set(x, y, y === 158 ? P.yellow : P.syrup);
      continue;
    }
    for (let y = top; y < TEXT_TOP; y++) {
      const depth = y - top;
      const speck = noise(x, y) > 0.82;
      set(x, y, depth < 2 ? P.earthLight : speck ? P.earthDark : P.earth);
    }
  }
  // The bridge: a stretched blob, its face underneath.
  const bridgeY = ground(GAP[0] - 1);
  for (let x = GAP[0] - 2; x < GAP[1] + 2; x++) {
    const sag = Math.round(2 * Math.sin(((x - GAP[0] + 2) / (GAP[1] - GAP[0] + 4)) * Math.PI));
    set(x, bridgeY + sag, P.jelly);
    set(x, bridgeY + sag + 1, P.bridge);
    set(x, bridgeY + sag + 2, P.jellyDark);
  }
  set(GAP[0] + 3, bridgeY + 3, P.white);
  set(GAP[0] + 5, bridgeY + 3, P.white);
  // A steel block on the right.
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 12; x++) {
      const pen = y === 15 || x === 11 ? P.steelDark : y === 0 || x === 0 ? P.steelLight : P.steel;
      set(124 + x, ground(130) - 16 + y, pen);
    }

  // The name: BLOBLINS in fat jelly letters, glossy on top, darker below.
  const SX = 3;
  const SY = 4;
  const LOGO_TOP = 8;
  const LOGO_ROWS = 9;
  const columns: string[][] = []; // the logo's columns of glyph pixels, a blank one between letters
  'BLOBLINS'.split('').forEach((ch, i) => {
    const rows = LOGO_LETTERS[ch];
    if (i) columns.push([]);
    for (let c = 0; c < rows[0].length; c++) columns.push(rows.map((r) => r[c]));
  });
  const width = columns.length * SX;
  const left = Math.round((W - width) / 2);
  const lit = (gx: number, gy: number): boolean =>
    gx >= 0 && gy >= 0 && gx < columns.length && columns[gx][gy] === '#';
  const logoPixel = (x: number, y: number): number | undefined => {
    const gx = Math.floor((x - left) / SX);
    const gy = Math.floor((y - LOGO_TOP) / SY);
    if (x < left || y < LOGO_TOP || !lit(gx, gy)) return undefined;
    const px = (x - left) % SX;
    const py = (y - LOGO_TOP) % SY;
    const up = lit(gx, gy - 1);
    const down = lit(gx, gy + 1);
    const leftOn = lit(gx - 1, gy);
    const rightOn = lit(gx + 1, gy);
    // round the outer corners
    if (!up && !leftOn && px === 0 && py === 0) return undefined;
    if (!up && !rightOn && px === SX - 1 && py === 0) return undefined;
    if (!down && !leftOn && px === 0 && py === SY - 1) return undefined;
    if (!down && !rightOn && px === SX - 1 && py === SY - 1) return undefined;
    if (!up && py === 1 && px > 0 && px < SX - 1 + (rightOn ? 1 : 0)) return P.white;
    if (!down && py >= SY - 1) return P.jellyDark;
    if (!rightOn && px === SX - 1) return P.jellyDark;
    return P.jelly;
  };
  // the shadow first, then the letters
  for (let y = LOGO_TOP; y < LOGO_TOP + LOGO_ROWS * SY + 3; y++)
    for (let x = left; x < left + width + 2; x++)
      if (logoPixel(x - 1, y - 2) !== undefined && logoPixel(x, y) === undefined) set(x, y, P.steelDark);
  for (let y = LOGO_TOP; y < LOGO_TOP + LOGO_ROWS * SY; y++)
    for (let x = left; x < left + width; x++) {
      const pen = logoPixel(x, y);
      if (pen !== undefined) set(x, y, pen);
    }
  // Drips of jelly from the letters.
  for (const [x, length] of [
    [left + 4, 5],
    [left + 40, 7],
    [left + 85, 4],
    [left + 116, 6],
  ])
    for (let i = 0; i < length; i++) {
      const y = LOGO_TOP + LOGO_ROWS * SY - 1 + i;
      if (get(x, y - 1) !== P.black || i === 0) set(x, y, i === length - 1 ? P.jellyDark : P.jelly);
    }

  // The jar, hanging on the left, and blobs dropping from it.
  const JAR_X = 10;
  const JAR_Y = 58;
  stamp(JAR, JAR_X, JAR_Y, 2);
  for (let y = LOGO_TOP + LOGO_ROWS * SY + 4; y < JAR_Y; y++) set(JAR_X + 9, y, P.steel);
  stamp(frame('fall', 0), JAR_X + 6, JAR_Y + 30, 2);
  stamp(frame('fall', 1), JAR_X + 6, JAR_Y + 48, 2);
  // Blobs on their way home.
  const walker = (x: number, i = 0): void => {
    stamp(frame('walk', i), x, ground(x + 4) - 12, 2);
  };
  walker(30, 0);
  walker(44, 1);
  stamp(frame('walk', 0), GAP[0] + 6, bridgeY - 12, 2);
  walker(96, 1);
  walker(108, 0);
  // A bouncer guarding the edge, a bubble floating down.
  stamp(frame('bounce', 1), 4, ground(8) - 14, 2);
  stamp(frame('float', 0), 74, 72, 2);
  // The pot, on the right.
  const POT_X = 140;
  stamp(POT, POT_X - 10, ground(POT_X) - 20, 2);
  return pens;
}

/** The title picture as a 16K mode 0 screen (standard CRTC layout, 80 bytes a line). */
export function titleScreen(): Uint8Array {
  const pens = titlePens();
  const screen = new Uint8Array(0x4000);
  for (let y = 0; y < H; y++) {
    const offset = (y >> 3) * 80 + (y & 7) * 0x800;
    screen.set(encodeRow(pens.subarray(y * W, (y + 1) * W)), offset);
  }
  return screen;
}
