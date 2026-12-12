/**
 * The title picture, shown while the game loads and on the title screen: an
 * aurora over the night sky of the planet Aurora, its mountains and the
 * colony's domes, and the name of the game. 160 x 200 mode 0 pixels; the
 * bottom 24 lines stay black for the text the game writes.
 */
import { glyph } from '../../lib/font';
import { encodeRow, PEN } from './palette';

export const TITLE_WIDTH = 160;
export const TITLE_HEIGHT = 200;
const W = TITLE_WIDTH;
const H = TITLE_HEIGHT;
const P = PEN;
const HORIZON = 150;
/** The lines the game writes "press fire" and the controls on. */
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

export function titlePens(): Uint8Array {
  const pens = new Uint8Array(W * H);
  const set = (x: number, y: number, pen: number): void => {
    if (x >= 0 && y >= 0 && x < W && y < H) pens[y * W + x] = pen;
  };

  // The night sky, a little blue near the horizon, and stars.
  for (let y = 0; y < HORIZON; y++)
    for (let x = 0; x < W; x++) {
      const pen =
        y > HORIZON - 30 ? dither(x, y, P.black, P.blue, Math.floor((y - HORIZON + 30) / 7)) : P.black;
      set(x, y, pen);
      const star = noise(x, y);
      if (star > 0.992) set(x, y, P.white);
      else if (star > 0.982) set(x, y, P.grey);
    }

  // The aurora: two curtains waving across the sky, bright at the bottom
  // edge and fading upwards, green into cyan and mauve.
  const curtains = [
    {
      base: 92,
      amp: 14,
      freq: 0.045,
      phase: 0.4,
      height: 46,
      colours: [P.mauve, P.green, P.seaGreen, P.brightGreen],
    },
    { base: 118, amp: 10, freq: 0.06, phase: 2.2, height: 34, colours: [P.blue, P.sky, P.seaGreen, P.cyan] },
  ];
  for (const c of curtains)
    for (let x = 0; x < W; x++) {
      const bottom = Math.round(c.base + c.amp * Math.sin(x * c.freq + c.phase) + 4 * Math.sin(x * 0.21));
      // Rays: columns reach to different heights, as the light of an aurora falls in folds.
      const fold = Math.abs(Math.sin(x * 0.13 + c.phase)) * Math.abs(Math.sin(x * 0.047 + 2 * c.phase));
      const reach = c.height * (0.25 + 0.75 * fold);
      for (let y = Math.round(bottom - reach); y <= bottom; y++) {
        const t = (bottom - y) / reach; // 0 at the bright edge, 1 at the top
        const level = Math.min(c.colours.length - 1, Math.floor((1 - t) * c.colours.length));
        // The top fades into the sky in a dither.
        if (t > 0.5 && dither(x, y, 0, 1, Math.floor((1 - t) * 8)) === 0) continue;
        set(x, y, c.colours[level]);
      }
    }

  // The mountains: two ridges, the far one in mauve, the near one in orange.
  for (let x = 0; x < W; x++) {
    const far = Math.round(HORIZON - 14 - 10 * Math.abs(Math.sin(x * 0.035 + 1)) - 6 * Math.sin(x * 0.11));
    const near = Math.round(HORIZON - 4 - 7 * Math.abs(Math.sin(x * 0.05 + 3)) - 3 * Math.sin(x * 0.23));
    for (let y = far; y < HORIZON + 26; y++) set(x, y, y < near ? P.mauve : P.black);
    for (let y = near; y < near + 2; y++) set(x, y, P.orange);
    for (let y = near + 2; y < TEXT_TOP; y++)
      set(x, y, dither(x, y, P.red, P.black, Math.min(4, (y - near) >> 2)));
  }

  // The colony: three domes on the plain, lit windows.
  for (const [cx, r] of [
    [44, 9],
    [62, 6],
    [118, 8],
  ]) {
    const ground = HORIZON + 4;
    for (let y = ground - r; y <= ground; y++)
      for (let x = cx - 2 * r; x <= cx + 2 * r; x++) {
        const dx = (x - cx) / 2;
        const dy = ground - y;
        if (dx * dx + dy * dy <= r * r) set(x, y, dx * dx + dy * dy > (r - 1) * (r - 1) ? P.cyan : P.blue);
      }
    for (let i = -1; i <= 1; i++) set(cx + 3 * i, ground - 2, P.yellow);
  }

  // The name: AURORA in large letters, RESCUE under it, in shades of light.
  const word = (text: string, top: number, scale: number, shades: number[]): void => {
    const width = text.length * 6 * scale - scale;
    const left = Math.round((W - width) / 2);
    [...text].forEach((ch, i) => {
      glyph(ch).forEach((row, gy) => {
        for (let gx = 0; gx < 5; gx++) {
          if (!(row & (0x10 >> gx))) continue;
          for (let sy = 0; sy < scale; sy++)
            for (let sx = 0; sx < scale; sx++) {
              const y = top + gy * scale + sy;
              const shade =
                shades[
                  Math.min(shades.length - 1, Math.floor(((gy * scale + sy) * shades.length) / (7 * scale)))
                ];
              set(left + (i * 6 + gx) * scale + sx, y, shade);
              // A shadow under each letter.
              if (sy === scale - 1 && !(gy < 6 && glyph(ch)[gy + 1] & (0x10 >> gx)))
                set(left + (i * 6 + gx) * scale + sx, y + 1, P.blue);
            }
        }
      });
    });
  };
  word('AURORA', 12, 3, [P.white, P.cyan, P.cyan, P.brightGreen, P.seaGreen, P.green]);
  word('RESCUE', 40, 2, [P.yellow, P.yellow, P.orange, P.orange, P.red]);

  // The bottom: black, for the game's text.
  for (let y = TEXT_TOP; y < H; y++) for (let x = 0; x < W; x++) set(x, y, P.black);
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
