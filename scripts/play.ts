/**
 * Plays a disc of disks/ headless: builds it, boots a CPC 6128 from it with
 * the command the disc suggests (as the Disks screen does), follows a script
 * of actions and writes the screenshots to disks/<id>/build/shots/.
 *
 * Usage: npm run play -- <id> [--profile ROUTINE] [--top N] [--out DIR] action...
 *
 * Actions:
 *   wait:SECONDS             let the machine run
 *   hold:KEYS:SECONDS        hold keys down, then let them go (and run 0.1 s)
 *   press:KEYS release:KEYS  keys stay down between the two
 *   shot:NAME                the screen as NAME.png
 *   peek:WHERE[:COUNT]       print bytes of RAM
 *   set:WHERE:VALUE          write a byte of RAM
 *   profile                  start the profile again from here (with --profile)
 * KEYS: keys joined with +: u d l r f (the cursor keys and space, "rf" is right
 *   and fire), a CPC key name (space, return, esc, shift, up...), a letter or a
 *   digit, and the game's own names (its tools/player.ts).
 * WHERE: a label of the program (an assembled disc), &hex, or label+offset.
 * --profile ROUTINE: prints the share of time spent in ROUTINE (a label, such
 *   as the loop that waits for the frame flyback) and the routines that take
 *   the most time.
 * A disc's tools/player.ts can add actions: Neon Heat has auto, seek and tp.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { parseDsk } from '../src/disk/dsk';
import { buildDisc, DISKS_ROOT } from '../disks/lib/load';
import { DiscPlayer, formatProfile, parseAction } from '../disks/lib/player';
import { nodeCpc6128 } from './roms';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    profile: { type: 'string' },
    top: { type: 'string', default: '10' },
    out: { type: 'string' },
  },
});

const [id, ...script] = positionals;
if (!id) {
  console.error('Usage: npm run play -- <id> [--profile ROUTINE] [--top N] [--out DIR] action...');
  process.exit(1);
}

const disc = await buildDisc(id);
// read the script before booting: a typo stops it at once
for (const text of script) parseAction(text, disc.extension);
const out = values.out ?? join(DISKS_ROOT, id, 'build', 'shots');
mkdirSync(out, { recursive: true });

const player = new DiscPlayer(nodeCpc6128(), {
  ...disc.extension,
  symbols: disc.symbols,
  ...(disc.labels ? { labels: disc.labels } : {}),
  profile: values.profile !== undefined,
  log: (line) => {
    console.log(line);
  },
  onShot: (name, picture) => {
    const file = join(out, `${name}.png`);
    writeFileSync(file, picture);
    console.log(`shot ${file}, pc=&${player.cpc.cpu.pc.toString(16)}`);
  },
});
console.log(`${id}: ${player.boot(parseDsk(disc.disk))}`);
player.play(script);
if (values.profile !== undefined) {
  for (const line of formatProfile(player.profile(values.profile, Number(values.top)))) console.log(line);
}
