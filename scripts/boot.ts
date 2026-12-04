/**
 * Headless boot check: runs the CPC for a few seconds of emulated time and
 * dumps the screen as a PPM image plus the text found in video RAM.
 * Usage: npx tsx scripts/boot.ts [out.ppm]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { Cpc, CPU_CLOCK, SCREEN_WIDTH, SCREEN_HEIGHT } from '../src/cpc/cpc';

const cpc = new Cpc({ system: new Uint8Array(readFileSync('public/roms/cpc6128.rom')) });
const t0 = performance.now();
cpc.run(CPU_CLOCK * 3);
const ms = performance.now() - t0;
console.log(`3s emulated in ${ms.toFixed(0)} ms (${((3000 / ms) * 100).toFixed(0)}% speed), frames=${cpc.frameCount}, pc=${cpc.cpu.pc.toString(16)}`);

const out = process.argv[2];
if (out) {
  const header = Buffer.from(`P6 ${SCREEN_WIDTH} ${SCREEN_HEIGHT} 255\n`);
  const px = Buffer.alloc(SCREEN_WIDTH * SCREEN_HEIGHT * 3);
  cpc.frameBuffer.forEach((v, i) => { px[i * 3] = v & 0xff; px[i * 3 + 1] = (v >> 8) & 0xff; px[i * 3 + 2] = (v >> 16) & 0xff; });
  writeFileSync(out, Buffer.concat([header, px]));
  console.log(`wrote ${out}`);
}
