/** Writes PNG previews of the city: npx tsx games/neonheat/assets/preview.ts [out dir] */
import { mkdirSync, writeFileSync } from 'node:fs';
import { penPng } from './common';
import { buildTiles, MAP_H, MAP_W, TILE_LINES, TILE_PX, World } from './world';

const out = process.argv[2] ?? 'games/neonheat/build/preview';
mkdirSync(out, { recursive: true });
const world = new World();
const set = buildTiles(world);
console.log(`${set.tiles.length} tiles`);
writeFileSync(
  `${out}/world.png`,
  penPng(MAP_W * TILE_PX, MAP_H * TILE_LINES, (x, y) => world.pen(x, y), 1),
);
for (let sy = 0; sy < 3; sy++) {
  for (let sx = 0; sx < 4; sx++) {
    writeFileSync(
      `${out}/screen-${sx}-${sy}.png`,
      penPng(160, 176, (x, y) => world.pen(sx * 160 + x, sy * 176 + y), 2),
    );
  }
}

// Sprite sheet over a road and a sidewalk.
import { allSprites } from './sprites';
const sprites = allSprites();
const sheetW = 160;
const sheetH = 120;
const sheet = new Uint8Array(sheetW * sheetH).map((_, i) => (Math.floor(i / sheetW) < 60 ? 0 : 3));
let cx = 2;
let cy = 2;
let rowH = 0;
for (const s of sprites) {
  if (cx + s.width > sheetW) {
    cx = 2;
    cy += rowH + 3;
    rowH = 0;
  }
  for (let y = 0; y < s.height; y++) {
    for (let x = 0; x < s.width; x++) {
      const p = s.pens[y * s.width + x];
      if (p) sheet[(cy + y) * sheetW + cx + x] = p;
    }
  }
  cx += s.width + 2;
  rowH = Math.max(rowH, s.height);
}
writeFileSync(
  `${out}/sprites.png`,
  penPng(sheetW, sheetH, (x, y) => sheet[y * sheetW + x], 4),
);
