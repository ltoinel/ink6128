/**
 * Headless run: boots the CPC (optionally with a disk and a command to type),
 * then saves the screen as a PPM image.
 *
 * Usage: npx tsx scripts/boot.ts [--disk file.dsk] [--type 'RUN"DISC'] [--seconds 3] [--out screen.ppm]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { BOOT_SECONDS, CPU_CLOCK, SCREEN_HEIGHT, SCREEN_WIDTH } from '../src/cpc/cpc';
import { parseDsk } from '../src/disk/dsk';
import { KeyboardInput } from '../src/input';
import { nodeCpc6128 } from './roms';

const { values } = parseArgs({
  options: {
    disk: { type: 'string' },
    type: { type: 'string' },
    seconds: { type: 'string', default: '3' },
    out: { type: 'string' },
  },
});

const cpc = nodeCpc6128();
if (values.disk) cpc.insertDisk(parseDsk(new Uint8Array(readFileSync(values.disk))));
const input = new KeyboardInput(cpc.keyboard);
cpc.onFrame = () => {
  input.tick();
};

const start = performance.now();
cpc.run(BOOT_SECONDS * CPU_CLOCK);
if (values.type) input.typeText(`${values.type}\n`);
cpc.run(Number(values.seconds) * CPU_CLOCK);
const elapsed = performance.now() - start;
const emulated = BOOT_SECONDS + Number(values.seconds);
console.log(
  `${emulated}s emulated in ${elapsed.toFixed(0)} ms (${((emulated * 100_000) / elapsed).toFixed(0)}% speed), ` +
    `pc=${cpc.cpu.pc.toString(16)}`,
);

if (values.out) {
  const header = Buffer.from(`P6 ${SCREEN_WIDTH} ${SCREEN_HEIGHT} 255\n`);
  const pixels = Buffer.alloc(SCREEN_WIDTH * SCREEN_HEIGHT * 3);
  cpc.video.frameBuffer.forEach((abgr, i) => {
    pixels[i * 3] = abgr & 0xff;
    pixels[i * 3 + 1] = (abgr >> 8) & 0xff;
    pixels[i * 3 + 2] = (abgr >> 16) & 0xff;
  });
  writeFileSync(values.out, Buffer.concat([header, pixels]));
  console.log(`wrote ${values.out}`);
}
