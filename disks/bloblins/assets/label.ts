/**
 * Draws label.png, the picture on the disc's label, from the title picture:
 * the jar, the blobs on the hill, the bridge and the pot (the disc's label
 * already writes the name).
 *
 * Usage: npx tsx disks/bloblins/assets/label.ts (after changing the title picture)
 *        npx tsx disks/bloblins/assets/label.ts --title out.png (the whole title picture)
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { penPng } from './palette';
import { TITLE_HEIGHT, TITLE_WIDTH, titlePens } from './title';

export const LABEL = { left: 4, top: 56, width: 128, height: 104 };

export function labelPng(): Uint8Array {
  const pens = titlePens();
  return penPng(LABEL.width, LABEL.height, (x, y) => pens[(LABEL.top + y) * TITLE_WIDTH + LABEL.left + x], 2);
}

export function titlePng(): Uint8Array {
  const pens = titlePens();
  return penPng(TITLE_WIDTH, TITLE_HEIGHT, (x, y) => pens[y * TITLE_WIDTH + x], 2);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const at = process.argv.indexOf('--title');
  if (at > 0) writeFileSync(process.argv[at + 1], titlePng());
  else writeFileSync(fileURLToPath(new URL('../label.png', import.meta.url)), labelPng());
}
