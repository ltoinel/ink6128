/** Neon Heat as the emulator page shows it: its disc, and the title picture on the label. */
import type { GameEntry } from '../types';
import { penPng } from './assets/common';
import { titlePens } from './assets/title';
import { buildDisk } from './build';

/** The middle of the title picture: the logo over the sun, the towers on each side. */
const WIDTH = 160;
const LABEL = { left: 16, top: 0, width: 128, height: 104 };

export const game: GameEntry = {
  title: 'Neon Heat',
  tagline: 'Palmera Bay after dark: steal, drive, get rich.',
  labelColour: '#f4ecdf',
  disk: buildDisk,
  label: () => {
    const pens = titlePens();
    return penPng(LABEL.width, LABEL.height, (x, y) => pens[(LABEL.top + y) * WIDTH + LABEL.left + x], 2);
  },
};
