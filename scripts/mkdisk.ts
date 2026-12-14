/**
 * Builds a CPC disc image from files on your computer.
 *
 * Usage: npm run mkdisk -- [options] file...
 *   -o, --out file.dsk   image to create (default: disc.dsk), or to update with --add
 *   --add                add the files to an existing image instead of a blank one
 *   --system             blank disc in system format (CP/M) instead of data format
 *
 * file.bas / file.txt    BASIC listing, stored as an ASCII file (RUN"FILE works);
 *                        lines without numbers are numbered 10, 20, 30…
 * file.bin@4000[,4010]   binary file with an AMSDOS header: load address, entry point (hex)
 * other files            stored as they are
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { parseArgs } from 'node:util';
import { basicSource, FILE_TYPE, writeFile, type AmsdosHeader } from '../src/disk/amsdos';
import { listFiles, parseDsk } from '../src/disk/dsk';
import { createBlankDisk, serializeDsk } from '../src/disk/dsk-writer';

const BASIC_EXTENSIONS = new Set(['.bas', '.txt']);

interface Input {
  path: string;
  header?: AmsdosHeader;
}

/** A load address and an optional entry point, in hexadecimal (4000, &4000, 0x4000 or $4000). */
const ADDRESSES = /^(?:&|0x|\$)?[0-9a-f]+(?:,(?:&|0x|\$)?[0-9a-f]+)?$/i;

/**
 * "game.bin@4000,4010" → the path and its load address and entry point. Only
 * a last '@' followed by addresses starts them, so a path may hold one
 * ("me@home/game.bin@4000", "me@home/notes.txt").
 */
export function parseInput(spec: string): Input {
  const at = spec.lastIndexOf('@');
  if (at <= 0 || !ADDRESSES.test(spec.slice(at + 1))) return { path: spec };
  const path = spec.slice(0, at);
  const addresses = spec.slice(at + 1);
  const hex = (text: string): number => parseInt(text.replace(/^(&|0x|\$)/i, ''), 16);
  const parts = addresses.split(',');
  const load = hex(parts[0]);
  const exec = parts.length > 1 ? hex(parts[1]) : load;
  if (load > 0xffff || exec > 0xffff) {
    throw new Error(
      `Bad addresses in ${spec}: use file.bin@4000 or file.bin@4000,4010 (hexadecimal, up to FFFF)`,
    );
  }
  return { path, header: { type: FILE_TYPE.binary, load, exec } };
}

/** The AMSDOS name: the file name in upper case, cut to 8.3. */
function amsdosName(path: string): string {
  const extension = extname(path).slice(1, 4);
  const base = basename(path, extname(path))
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 8);
  return (extension ? `${base}.${extension}` : base).toUpperCase();
}

function main(): void {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string', short: 'o', default: 'disc.dsk' },
      add: { type: 'boolean', default: false },
      system: { type: 'boolean', default: false },
    },
  });
  if (positionals.length === 0) {
    console.error('Usage: npm run mkdisk -- [-o disc.dsk] [--add] [--system] game.bas loader.bin@4000 …');
    process.exit(1);
  }
  const disk = values.add
    ? parseDsk(new Uint8Array(readFileSync(values.out)))
    : createBlankDisk(values.system ? 'system' : 'data');
  for (const spec of positionals) {
    const { path, header } = parseInput(spec);
    const contents = new Uint8Array(readFileSync(path));
    const name = amsdosName(path);
    if (header) writeFile(disk, name, contents, header);
    else if (BASIC_EXTENSIONS.has(extname(path).toLowerCase())) {
      writeFile(disk, name, basicSource(new TextDecoder('latin1').decode(contents)));
    } else writeFile(disk, name, contents);
  }
  writeFileSync(values.out, serializeDsk(disk));
  console.log(`${values.out}: ${listFiles(disk).join(', ')}`);
}

if (process.argv[1]?.endsWith('mkdisk.ts')) main();
