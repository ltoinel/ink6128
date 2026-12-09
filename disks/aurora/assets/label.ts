/**
 * Draws label.png, the picture on the disc's label, from the title picture:
 * the aurora and the name, with the sky around them.
 *
 * Usage: npx tsx disks/aurora/assets/label.ts (after changing the title picture)
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { penPng } from './palette';
import { TITLE_WIDTH, titlePens } from './title';

const LABEL = { left: 16, top: 4, width: 128, height: 104 };

export function labelPng(): Uint8Array {
  const pens = titlePens();
  return penPng(LABEL.width, LABEL.height, (x, y) => pens[(LABEL.top + y) * TITLE_WIDTH + LABEL.left + x], 2);
}

/** The whole title picture, to look at it: npx tsx disks/aurora/assets/label.ts --title out.png */
export function titlePng(): Uint8Array {
  const pens = titlePens();
  return penPng(TITLE_WIDTH, 200, (x, y) => pens[y * TITLE_WIDTH + x], 2);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const at = process.argv.indexOf('--title');
  if (at > 0) writeFileSync(process.argv[at + 1], titlePng());
  else writeFileSync(fileURLToPath(new URL('../label.png', import.meta.url)), labelPng());
}
