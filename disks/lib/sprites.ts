/**
 * Sprites drawn as text for the engine of disks/lib/asm: one character a
 * mode 0 pixel, an even number of pixels on each row. screen.asm's
 * xor_sprite draws them with XOR over pen 0, so pen 0 pixels leave the
 * screen as it is.
 */
import { encodeRow } from './palette';
import { constantName, dbLines } from './tables';

export interface Sprite {
  name: string;
  /** Width in bytes (two pixels each) and height in lines. */
  width: number;
  height: number;
  bytes: number[];
}

/** The pen number of each character of a drawing, such as { '.': 0, w: 14 }. */
export type PenChars = Readonly<Record<string, number>>;

/** A sprite from its rows of characters, each one a pen of `chars`. */
export function spriteFromText(name: string, rows: readonly string[], chars: PenChars): Sprite {
  if (rows.length === 0) throw new Error(`Sprite ${name}: no rows`);
  const width = rows[0].length;
  if (width === 0 || width % 2 || rows.some((row) => row.length !== width))
    throw new Error(`Sprite ${name}: uneven rows`);
  const bytes = rows.flatMap((row) =>
    encodeRow(
      [...row].map((ch) => {
        const pen = chars[ch] as number | undefined;
        if (pen === undefined) throw new Error(`Sprite ${name}: no pen "${ch}"`);
        return pen;
      }),
    ),
  );
  return { name, width: width / 2, height: rows.length, bytes };
}

/** The rows turned left to right: a sprite facing the other way. */
export const mirror = (rows: readonly string[]): string[] => rows.map((row) => [...row].reverse().join(''));

/**
 * The frames of an animated sprite, all of one size: the first named `name`,
 * the next ones `name_2`, `name_3`... laid out one after the other, so that
 * the game steps from one to the next by SPR_<NAME>_NEXT bytes (frameSteps).
 */
export function spriteFrames(
  name: string,
  frames: readonly (readonly string[])[],
  chars: PenChars,
): Sprite[] {
  const sprites = frames.map((rows, i) => spriteFromText(i ? `${name}_${i + 1}` : name, rows, chars));
  if (sprites.some((s) => s.width !== sprites[0].width || s.height !== sprites[0].height))
    throw new Error(`Sprite ${name}: frames of different sizes`);
  return sprites;
}

/** The size of a sprite in the game: its width and height bytes, then its bytes. */
export const spriteSize = (s: Sprite): number => 2 + s.width * s.height;

/** SPR_<NAME>_NEXT for each first frame: the bytes from one frame to the next. */
export function frameSteps(sprites: readonly Sprite[]): Record<string, number> {
  const steps: Record<string, number> = {};
  for (const s of sprites)
    if (!/_\d+$/.test(s.name)) steps[`SPR_${constantName(s.name)}_NEXT`] = spriteSize(s);
  return steps;
}

/** The sprites as source: `spr_<name>:` then the width, the height and the bytes. */
export function spritesAsm(sprites: readonly Sprite[]): string[] {
  return sprites.flatMap((s) => [`spr_${s.name}:`, `        db ${s.width},${s.height}`, ...dbLines(s.bytes)]);
}
