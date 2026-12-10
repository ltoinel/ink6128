/**
 * Creates the folder of a new disc in disks/, laid out as every disc is
 * (disks/lib/manifest.ts): disk.json, a placeholder label.png, build.ts,
 * README.md and a first program in src/ that already runs.
 *
 * Usage: npm run new-disk -- <id> [--title "My Game"] [--tagline "..."] [--asm]
 *   <id>       folder name and link name (?disk=<id>): lower case letters, digits, -
 *   --title    the name on the label (default: the id)
 *   --tagline  the line under the disc
 *   --asm      a Z80 assembly program started by a BASIC loader, instead of BASIC
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  BUILD_FILE,
  DISK_ID,
  LABEL_FILE,
  MANIFEST_FILE,
  README_FILE,
  SHARED_DIR,
  SOURCE_DIR,
  type DiskManifest,
} from '../disks/lib/manifest';
import { mode0Png } from '../disks/lib/png';
import { DISKS } from './build-disks';

export type DiskKind = 'basic' | 'asm';

export interface NewDisk {
  title?: string;
  tagline?: string;
  kind?: DiskKind;
}

/** The longest AMSDOS file name, before the extension. */
const AMSDOS_NAME_LENGTH = 8;
const DEFAULT_LABEL_COLOUR = '#f7f6f2';

/** The disc's program name on the disc: the id in capitals, letters and digits, 8 at most. */
export function programName(id: string): string {
  return id
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, AMSDOS_NAME_LENGTH);
}

/** Text a BASIC string or an assembly db can hold: printable ASCII, no quote. */
const cpcText = (text: string): string => text.replace(/[^\x20-\x7e]|"/g, '');

/** A placeholder label: a sunset over a grid, in mode 0 colours, to replace with the disc's own. */
export function placeholderLabel(): Uint8Array {
  const WIDTH = 128;
  const HEIGHT = 104;
  const HORIZON = 64;
  // firmware colours: blue, bright blue, mauve, bright magenta, orange, bright yellow
  const sky = [1, 2, 4, 8, 15, 24];
  const SUN = 24;
  const GROUND = 0;
  const GRID = 8;
  return mode0Png(WIDTH, HEIGHT, (x, y) => {
    if (y < HORIZON) {
      const sun = (x - WIDTH / 2) ** 2 * 0.25 + (y - HORIZON) ** 2 < 22 ** 2;
      if (sun && (y % 6 !== 0 || y < HORIZON - 18)) return SUN;
      const band = (y / HORIZON) * (sky.length - 1);
      const i = Math.floor(band);
      // a 2 x 2 dither between two bands
      return band - i > [0.2, 0.6, 0.8, 0.4][(x & 1) + 2 * (y & 1)] ? sky[i + 1] : sky[i];
    }
    const depth = y - HORIZON + 1;
    const across = Math.round(((x - WIDTH / 2) * 8) / depth) % 6 === 0;
    const along = Math.round(Math.log2(depth) * 4) % 3 === 0;
    return across || along ? GRID : GROUND;
  });
}

function basicFiles(id: string, title: string): Record<string, string> {
  const name = programName(id);
  return {
    [`${SOURCE_DIR}/main.bas`]: [
      `10 ' ${cpcText(title)}`,
      '20 MODE 1:BORDER 1:INK 0,1:INK 1,24:INK 2,20:INK 3,6',
      `30 PEN 1:LOCATE 2,2:PRINT "${cpcText(title)}"`,
      '40 PEN 2:LOCATE 2,4:PRINT "Edit src/main.bas, then npm run dev."',
      '50 PEN 3:LOCATE 2,24:PRINT "Press a key";',
      '60 CALL &BB18:MODE 2',
      '',
    ].join('\n'),
    [BUILD_FILE]: `/** Builds ${title}'s disc: src/main.bas as ${name}.BAS, which RUN"${name} starts. */
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dataDisc, readText } from '../lib/disc';

const HERE = dirname(fileURLToPath(import.meta.url));

export function build(): Uint8Array {
  return dataDisc([{ name: '${name}.BAS', basic: readText(HERE, 'src/main.bas') }]);
}
`,
  };
}

function asmFiles(id: string, title: string): Record<string, string> {
  const name = programName(id);
  return {
    [`${SOURCE_DIR}/loader.bas`]: [
      `10 ' ${cpcText(title)}: loads the code below HIMEM and calls it`,
      `20 MEMORY &3FFF:MODE 1:LOAD"${name}.BIN":CALL &4000`,
      '',
    ].join('\n'),
    [`${SOURCE_DIR}/main.asm`]: `; ${cpcText(title)}: loaded at &4000 by ${name}.BAS, which CALLs it.

TXT_OUTPUT      equ &BB5A       ; firmware: prints the character in A
KM_WAIT_CHAR    equ &BB06       ; firmware: waits for a key, returns it in A

        org &4000
start:
        ld hl,message
.next:  ld a,(hl)
        or a
        jr z,.done
        call TXT_OUTPUT
        inc hl
        jr .next
.done:  call KM_WAIT_CHAR
        ret                     ; back to BASIC

message:
        db "${cpcText(title)}",13,10,13,10
        db "Edit src/main.asm, then npm run dev.",13,10
        db "Press a key",0
`,
    [BUILD_FILE]: `/**
 * Builds ${title}'s disc: the BASIC loader src/loader.bas as ${name}.BAS,
 * which RUN"${name} starts, and src/main.asm assembled into ${name}.BIN.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assembleFile, dataDisc, readText } from '../lib/disc';
import type { DiskWithSymbols } from '../lib/manifest';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, 'src');

/** The disc and the program's labels: npm run play and the tests name variables with them. */
export function buildWithSymbols(): DiskWithSymbols {
  const program = assembleFile(join(SRC, 'main.asm'), [SRC]);
  const disk = dataDisc([
    { name: '${name}.BAS', basic: readText(HERE, 'src/loader.bas') },
    { name: '${name}.BIN', binary: program.code, load: program.origin },
  ]);
  return { disk, symbols: program.symbols, labels: program.labels };
}

export function build(): Uint8Array {
  return buildWithSymbols().disk;
}
`,
  };
}

function readme(id: string, title: string, kind: DiskKind): string {
  const name = programName(id);
  const sources =
    kind === 'asm'
      ? '| `src/loader.bas` | The BASIC loader: loads the code and calls it |\n| `src/main.asm`   | The Z80 program, assembled at &4000           |'
      : '| `src/main.bas`   | The BASIC program                              |';
  return `# ${title}

What this disc is, in a line or two.

## How to play

\`RUN"${name}\`, or click the disc on the Disks screen.

## Folder

| Path             | What it holds                                  |
| ---------------- | ---------------------------------------------- |
| \`disk.json\`      | Title, tagline and label colour                |
| \`label.png\`      | The label picture, 512 x 208                   |
| \`build.ts\`       | Turns the sources into the disc                |
${sources}

\`npm run dev\` builds every disc, this one included, and shows it on the Disks screen.
`;
}

/** Writes the new disc's folder under `root`; returns the files written. */
export function scaffoldDisk(root: string, id: string, options: NewDisk = {}): string[] {
  if (!DISK_ID.test(id) || id === SHARED_DIR) {
    throw new Error(`"${id}" cannot name a disc: lower case letters, digits and -, starting with a letter`);
  }
  const dir = join(root, id);
  if (existsSync(dir)) throw new Error(`${dir} already exists`);
  const title = options.title ?? id;
  const kind = options.kind ?? 'basic';
  const manifest: DiskManifest = {
    title,
    tagline: options.tagline ?? 'One line about it, under the disc.',
    labelColour: DEFAULT_LABEL_COLOUR,
  };
  const files: Record<string, string | Uint8Array> = {
    [MANIFEST_FILE]: `${JSON.stringify(manifest, null, 2)}\n`,
    [LABEL_FILE]: placeholderLabel(),
    [README_FILE]: readme(id, title, kind),
    ...(kind === 'asm' ? asmFiles(id, title) : basicFiles(id, title)),
  };
  return Object.entries(files).map(([path, contents]) => {
    const file = join(dir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, contents);
    return file;
  });
}

function main(): void {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      title: { type: 'string' },
      tagline: { type: 'string' },
      asm: { type: 'boolean', default: false },
    },
  });
  const [id] = positionals;
  if (positionals.length !== 1) {
    console.error('Usage: npm run new-disk -- <id> [--title "My Game"] [--tagline "..."] [--asm]');
    process.exit(1);
  }
  const options: NewDisk = { kind: values.asm ? 'asm' : 'basic' };
  if (values.title !== undefined) options.title = values.title;
  if (values.tagline !== undefined) options.tagline = values.tagline;
  for (const file of scaffoldDisk(DISKS, id, options)) console.log(`created ${file}`);
  console.log(`Replace ${join(DISKS, id, LABEL_FILE)} with the disc's picture, then npm run dev.`);
}

if (process.argv[1]?.endsWith('new-disk.ts')) main();
