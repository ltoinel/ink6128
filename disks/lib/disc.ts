/**
 * Helpers for a disc's build.ts: read the sources of src/, assemble Z80 code
 * with the project's assembler, and write an AMSDOS data disc.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { basicSource, FILE_TYPE, writeFile } from '../../src/disk/amsdos';
import { createBlankDisk, serializeDsk } from '../../src/disk/dsk-writer';
import { assemble, type AsmResult } from '../../src/z80/asm';

/** A file to put on the disc. */
export type DiscFile =
  /** A BASIC listing, stored as ASCII as SAVE"name",A does: RUN"name works. */
  | { name: string; basic: string }
  /** Machine code or data, with the AMSDOS header LOAD and RUN read. */
  | { name: string; binary: Uint8Array; load: number; exec?: number };

/**
 * An AMSDOS data disc holding these files. The page starts it with the
 * command autostartCommand() finds, RUN" and the first BASIC file (or DISC).
 */
export function dataDisc(files: readonly DiscFile[]): Uint8Array {
  const disk = createBlankDisk('data');
  for (const file of files) {
    if ('basic' in file) writeFile(disk, file.name, basicSource(file.basic));
    else
      writeFile(disk, file.name, file.binary, {
        type: FILE_TYPE.binary,
        load: file.load,
        exec: file.exec ?? file.load,
      });
  }
  return serializeDsk(disk);
}

/** How the assembler reads an INCLUDE or INCBIN file. */
export type ReadSource = (path: string, binary: boolean) => string | Uint8Array;

/**
 * The INCLUDE reader of a game whose build generates part of its source.
 * The generated texts are served from memory, then files are looked for in
 * `sourceDir`. A copy of each generated text goes to `buildDir`, for people
 * to read, but it is never read back: the test files and `npm run disks`
 * build a game in parallel, and a build reading a file another build is
 * rewriting would get it cut short. The copy is written to a temporary name
 * and renamed, so a reader never sees half a file.
 */
export function generatedSources(
  sourceDir: string,
  buildDir: string,
  generated: Readonly<Record<string, string>>,
): ReadSource {
  mkdirSync(buildDir, { recursive: true });
  for (const [name, text] of Object.entries(generated)) {
    const file = join(buildDir, name);
    const temporary = `${file}.${randomUUID()}.tmp`;
    writeFileSync(temporary, text);
    renameSync(temporary, file);
  }
  return (path, binary) => {
    const text = generated[path] as string | undefined;
    if (text !== undefined) return binary ? new TextEncoder().encode(text) : text;
    const where = join(sourceDir, path);
    if (!existsSync(where)) throw new Error(`No file ${path}`);
    return binary ? new Uint8Array(readFileSync(where)) : readFileSync(where, 'utf8');
  };
}

/** A text file of a disc's folder, such as src/main.bas. */
export const readText = (dir: string, path: string): string => readFileSync(join(dir, path), 'utf8');

/** The assembled code: the bytes from its lowest to its highest address. */
export interface Assembled extends AsmResult {
  code: Uint8Array;
  origin: number;
}

/**
 * Assembles a Z80 source; INCLUDE and INCBIN are looked for in each folder
 * of `paths` in turn (the source's own folder first).
 */
export function assembleFile(file: string, paths: readonly string[]): Assembled {
  const result = assemble(readFileSync(file, 'utf8'), {
    fileName: file,
    readFile: (path, binary) => {
      const where = paths.map((dir) => join(dir, path)).find((p) => existsSync(p));
      if (!where) throw new Error(`No file ${path} in ${paths.join(', ')}`);
      return binary ? new Uint8Array(readFileSync(where)) : readFileSync(where, 'utf8');
    },
  });
  if (result.start === undefined || result.end === undefined) throw new Error(`${file} emits no code`);
  return { ...result, code: result.memory.slice(result.start, result.end + 1), origin: result.start };
}
