/**
 * The machines the tests start from, made without Vitest so that
 * tests/global-setup.ts can make them once for the whole run (see
 * tests/helpers/snapshots.ts).
 *
 * They draw no picture: drawing takes about 40 % of the emulation (see
 * Video.drawsPicture), and a snapshot holds the memory, not the picture.
 */
import { CPU_CLOCK } from '../../src/cpc/cpc';
import { saveSnapshot } from '../../src/cpc/snapshot';
import { nodeCpc6128, readRoms, type Cpc6128Roms } from '../../scripts/roms';
import { bootDisc } from './boot-disc';

/** Time for the firmware to reach the Ready prompt after power-on. */
export const BOOT_TIME = 2 * CPU_CLOCK;

let roms: Cpc6128Roms | undefined;

/** The ROMs of public/roms, read once. */
export function testRoms(): Cpc6128Roms {
  roms ??= readRoms();
  return roms;
}

/** A snapshot of a CPC 6128 just booted to the BASIC Ready prompt. */
export function bootReady(): Uint8Array {
  const cpc = nodeCpc6128({}, testRoms());
  cpc.video.drawsPicture = false;
  cpc.run(BOOT_TIME);
  return saveSnapshot(cpc);
}

/**
 * The games whose tests start from their title: how many frames of the title
 * (the game's `frames` counter) show that it is loaded, and the seconds of
 * the CPC's time the loader may take to get there.
 */
export const TITLES = {
  aurora: { frames: 1, seconds: 40 },
  bloblins: { frames: 25, seconds: 80 },
} as const;
export type TitleId = keyof typeof TITLES;

/** A snapshot of a game booted from its disc as the Disks screen does, its title playing. */
export async function loadTitle(id: TitleId): Promise<Uint8Array> {
  const { frames, seconds } = TITLES[id];
  const { cpc, symbol, input } = await bootDisc(id);
  if (!input.until(() => cpc.memory.ram[symbol('frames')] >= frames, seconds)) {
    throw new Error(`${id} showed no title after ${seconds} s`);
  }
  return saveSnapshot(cpc);
}
