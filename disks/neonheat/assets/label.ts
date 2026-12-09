/**
 * Draws label.png, the picture on the disc's label: the middle of the title
 * picture, the logo over the sun and a tower on each side.
 *
 * Usage: npx tsx disks/neonheat/assets/label.ts (after changing the title picture)
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { penPng } from './common';
import { titlePens } from './title';

/** The title picture's width in mode 0 pixels, and the part the label shows. */
const WIDTH = 160;
const LABEL = { left: 16, top: 0, width: 128, height: 104 };

export function labelPng(): Uint8Array {
  const pens = titlePens();
  return penPng(LABEL.width, LABEL.height, (x, y) => pens[(LABEL.top + y) * WIDTH + LABEL.left + x], 2);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(fileURLToPath(new URL('../label.png', import.meta.url)), labelPng());
}
