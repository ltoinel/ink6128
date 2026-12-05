/**
 * The title picture, shown while the game loads: a synthwave sunset over the
 * bay, the skyline and palm trees, and the name of the game in neon chrome.
 * 160 x 200 mode 0 pixels; the bottom 24 lines stay black for text.
 */
import { encodeRow, PEN } from './common';
import { glyph } from './font';

const W = 160;
const H = 200;
const P = PEN;
const HORIZON = 118;

/** Two colours mixed in a 2 x 2 checker, by amount 0-4. */
function dither(x: number, y: number, a: number, b: number, amount: number): number {
  const order = [0, 2, 3, 1];
  return order[(x & 1) + 2 * (y & 1)] < amount ? b : a;
}

export function titlePens(): Uint8Array {
  const pens = new Uint8Array(W * H);
  const set = (x: number, y: number, pen: number): void => {
    if (x >= 0 && y >= 0 && x < W && y < H) pens[y * W + x] = pen;
  };

  // The sky: violet at the top, through rose and magenta, to orange.
  const bands = [P.black, P.violet, P.rose, P.neon, P.orange, P.yellow];
  for (let y = 0; y < HORIZON; y++) {
    const t = (y / HORIZON) * (bands.length - 1);
    const i = Math.min(bands.length - 2, Math.floor(t));
    const f = Math.floor((t - i) * 5);
    for (let x = 0; x < W; x++) set(x, y, dither(x, y, bands[i], bands[i + 1], f));
  }
  // The sun, striped in its lower half.
  const sunX = 80;
  const sunY = 92;
  const radius = 40;
  for (let y = sunY - radius; y < HORIZON; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (x - sunX) * 2;
      const dy = y - sunY;
      if (dx * dx + dy * dy > radius * radius) continue;
      if (dy > 0 && dy % 8 < 1 + (dy >> 3)) continue; // the stripes widen towards the sea
      const t = (dy + radius) / (2 * radius);
      set(
        x,
        y,
        t < 0.35
          ? P.yellow
          : t < 0.6
            ? dither(x, y, P.yellow, P.orange, Math.floor((t - 0.35) * 16))
            : t < 0.8
              ? P.orange
              : P.neon,
      );
    }
  }
  // The skyline, in front of the sun, with lit windows.
  const towers = [
    [4, 22, 18], [20, 14, 30], [32, 10, 22], [40, 12, 46], [52, 8, 36], [102, 10, 40], [112, 16, 28],
    [126, 12, 52], [138, 8, 34], [146, 12, 24],
  ]; // prettier-ignore
  for (const [x0, w, h] of towers) {
    for (let y = HORIZON - h; y < HORIZON; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const window = (x - x0) % 3 === 1 && (y - (HORIZON - h)) % 4 === 2 && y < HORIZON - 3;
        const lit = (x * 7 + y * 13) % 5 < 2;
        set(x, y, window && lit ? ((x + y) % 3 ? P.yellow : P.cyan) : x === x0 ? 255 : P.black);
      }
    }
    // a neon line on top
    for (let x = x0; x < x0 + w; x++) set(x, HORIZON - h, P.neon);
  }
  // The sea, with the sun's reflection.
  for (let y = HORIZON; y < 160; y++) {
    const depth = y - HORIZON;
    for (let x = 0; x < W; x++) {
      let pen = depth < 6 ? dither(x, y, P.violet, P.asphalt, depth) : P.asphalt;
      if (depth % 3 === 1 && (x * 13 + y * 7) % 17 < 3) pen = P.violet;
      const spread = 22 - depth * 0.35;
      if (Math.abs(x - sunX) < spread && depth % 3 !== 2) {
        const glint = (x * 5 + y * 11) % 7 < 4;
        if (glint) pen = depth < 12 ? P.yellow : depth < 26 ? P.orange : P.neon;
      }
      set(x, y, pen);
    }
  }
  // The beach.
  for (let y = 160; y < 176; y++) {
    for (let x = 0; x < W; x++)
      set(x, y, y === 160 ? P.white : dither(x, y, P.sand, P.orange, y < 166 ? 0 : 1));
  }
  // Palm trees, black against the sky.
  const palm = (bx: number, by: number, lean: number, height: number): void => {
    let tx = bx;
    for (let i = 0; i < height; i++) {
      tx = bx + ((lean * i * i) / (height * height)) * 18;
      const y = by - i;
      for (let k = -1; k <= 1; k++) set(Math.round(tx) + k, y, P.black);
    }
    const cx = Math.round(tx);
    const cy = by - height;
    for (let f = 0; f < 7; f++) {
      const angle = Math.PI * (0.05 + f * 0.15) * (f % 2 ? 1 : 1) + (f > 3 ? Math.PI * 0.35 : 0);
      for (let r = 0; r < 26; r++) {
        const a = angle + (f < 4 ? -1 : 1) * 0;
        const x = cx + Math.cos(Math.PI - a - f * 0.42) * r * 0.5;
        const y = cy - Math.sin(a + f * 0.1) * r * 0.6 + (r * r) / 38;
        set(Math.round(x), Math.round(y), P.black);
        set(Math.round(x), Math.round(y) + 1, P.black);
        if (r > 4 && r < 22 && r % 3 === 0) {
          set(Math.round(x), Math.round(y) + 2, P.black);
          set(Math.round(x), Math.round(y) + 3, P.black);
        }
      }
    }
    for (let k = -2; k <= 2; k++) set(cx + k, cy, P.black);
  };
  palm(14, 175, 0.6, 96);
  palm(30, 175, -0.4, 70);
  palm(146, 175, -0.7, 104);

  // The name: big chrome letters with a black outline.
  const title = (text: string, top: number, scaleX: number, scaleY: number, colours: number[]): void => {
    const width = text.length * 6 * scaleX - scaleX;
    const left = Math.floor((W - width) / 2);
    const lit = (x: number, y: number): boolean => {
      const cx = Math.floor((x - left) / scaleX);
      const cy = Math.floor((y - top) / scaleY);
      if (cx < 0 || cy < 0 || cy > 6 || x < left) return false;
      const ch = text[Math.floor(cx / 6)] as string | undefined;
      if (!ch || cx % 6 === 5) return false;
      return ((glyph(ch)[cy] >> (4 - (cx % 6))) & 1) === 1;
    };
    for (let y = top - 2; y < top + 7 * scaleY + 2; y++) {
      for (let x = left - 2; x < left + width + 2; x++) {
        if (lit(x, y)) {
          const row = Math.floor(((y - top) / (7 * scaleY)) * colours.length);
          set(x, y, colours[Math.min(colours.length - 1, row)]);
        } else if (
          lit(x - 1, y - 1) ||
          lit(x + 1, y + 1) ||
          lit(x - 1, y) ||
          lit(x + 1, y) ||
          lit(x, y - 1) ||
          lit(x, y + 1)
        ) {
          set(x, y, P.black);
        }
      }
    }
  };
  title('NEON', 10, 3, 4, [P.white, P.cyan, P.cyan, P.sea, P.neon, P.rose, P.white]);
  title('HEAT', 44, 3, 4, [P.white, P.yellow, P.yellow, P.orange, P.neon, P.rose, P.white]);
  title('PALMERA BAY', 80, 1, 1, [P.white]);
  // Drop the unused helper colour (see the towers' edge).
  for (let i = 0; i < pens.length; i++) if (pens[i] === 255) pens[i] = P.violet;
  // The bottom stays black, for the game's text.
  for (let y = 176; y < H; y++) for (let x = 0; x < W; x++) set(x, y, P.black);
  return pens;
}

/** The picture as a 16K screen dump, to load at &C000. */
export function titleScreen(): Uint8Array {
  const pens = titlePens();
  const screen = new Uint8Array(0x4000);
  for (let y = 0; y < H; y++) {
    const offset = (y >> 3) * 80 + (y & 7) * 0x800;
    screen.set(encodeRow(pens.subarray(y * W, (y + 1) * W)), offset);
  }
  return screen;
}
