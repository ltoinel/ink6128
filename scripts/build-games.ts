/**
 * Builds every game of games/ for the emulator page: its disc and its label
 * picture go to public/games/, listed in public/games/index.json.
 *
 * Usage: npm run games [-- --out public/games]
 */
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import type { GameEntry } from '../games/types';
import type { GameListing } from '../src/ui/game-list';

const GAMES = 'games';

/** The games of games/, by folder name. */
export async function loadGames(root = GAMES): Promise<Map<string, GameEntry>> {
  const games = new Map<string, GameEntry>();
  for (const id of readdirSync(root).sort()) {
    const entry = join(root, id, 'game.ts');
    if (!existsSync(entry)) continue;
    const module = (await import(pathToFileURL(entry).href)) as { game?: GameEntry };
    if (!module.game) throw new Error(`${entry} exports no game`);
    games.set(id, module.game);
  }
  return games;
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { out: { type: 'string', default: 'public/games' } } });
  // Files are rewritten in place, so that a running dev server keeps serving the folder.
  mkdirSync(values.out, { recursive: true });
  const stale = new Set(readdirSync(values.out));
  const listing: GameListing[] = [];
  for (const [id, game] of await loadGames()) {
    writeFileSync(join(values.out, `${id}.dsk`), game.disk());
    writeFileSync(join(values.out, `${id}.png`), game.label());
    stale.delete(`${id}.dsk`);
    stale.delete(`${id}.png`);
    listing.push({
      id,
      title: game.title,
      tagline: game.tagline,
      labelColour: game.labelColour,
      disk: `${id}.dsk`,
      label: `${id}.png`,
    });
    console.log(`${values.out}/${id}.dsk: ${game.title}`);
  }
  writeFileSync(join(values.out, 'index.json'), `${JSON.stringify(listing, null, 2)}\n`);
  stale.delete('index.json');
  for (const name of stale) rmSync(join(values.out, name), { force: true });
}

if (process.argv[1]?.endsWith('build-games.ts')) await main();
