/**
 * Builds one disc of disks/ in Node, with what the headless player and the
 * tests need: the .dsk bytes, the assembler's symbols when build.ts gives
 * them, and the game's keys and actions of tools/player.ts when it has one.
 */
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BUILD_FILE, DISK_ID, PLAYER_FILE, type DiskBuild, type DiskWithSymbols } from './manifest';
import type { PlayerExtension } from './player';

/** The folder that holds the discs. */
export const DISKS_ROOT = 'disks';

export interface BuiltDisc extends DiskWithSymbols {
  extension: PlayerExtension;
}

const load = async <T>(file: string): Promise<Partial<T>> =>
  (await import(pathToFileURL(resolve(file)).href)) as Partial<T>;

/** Builds disks/<id>/ and reads its player extension. */
export async function buildDisc(id: string, root = DISKS_ROOT): Promise<BuiltDisc> {
  const dir = join(root, id);
  if (!DISK_ID.test(id) || !existsSync(join(dir, BUILD_FILE))) throw new Error(`No disc ${id} in ${root}/`);
  const module = await load<DiskBuild>(join(dir, BUILD_FILE));
  const playerFile = join(dir, PLAYER_FILE);
  const extension = existsSync(playerFile) ? await load<PlayerExtension>(playerFile) : {};
  if (module.buildWithSymbols) return { ...module.buildWithSymbols(), extension };
  if (!module.build) throw new Error(`${join(dir, BUILD_FILE)} exports no build()`);
  return { disk: module.build(), symbols: new Map(), extension };
}
