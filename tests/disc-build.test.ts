import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { generatedSources } from '../disks/lib/disc';
import { assemble } from '../src/z80/asm';

describe('generated sources of a game build', () => {
  const folders: string[] = [];
  const folder = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'ink6128-build-'));
    folders.push(dir);
    return dir;
  };
  afterEach(() => {
    for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('serves the generated text, whatever another build left in the build folder', () => {
    const src = folder();
    const build = folder();
    writeFileSync(join(src, 'main.asm'), 'org &4000\ninclude "bank.asm"\n');
    const readFile = generatedSources(src, build, { 'bank.asm': 'font: db 1,2,3\n' });
    // Another build of the same game rewriting its copy at this moment.
    writeFileSync(join(build, 'bank.asm'), '');
    const result = assemble(readFileSync(join(src, 'main.asm'), 'utf8'), { fileName: 'main.asm', readFile });
    expect(result.symbols.get('FONT')).toBe(0x4000);
  });

  it('keeps a whole copy for people to read, and no temporary file', () => {
    const build = folder();
    generatedSources(folder(), build, { 'data.asm': 'db 7\n' });
    expect(readFileSync(join(build, 'data.asm'), 'utf8')).toBe('db 7\n');
    expect(readdirSync(build)).toEqual(['data.asm']);
  });

  it('reads the other files from the source folder, as text or bytes', () => {
    const src = folder();
    writeFileSync(join(src, 'tiles.bin'), new Uint8Array([1, 2]));
    const readFile = generatedSources(src, folder(), { 'gen.asm': 'nop' });
    expect(readFile('tiles.bin', true)).toEqual(new Uint8Array([1, 2]));
    expect(readFile('gen.asm', true)).toEqual(new TextEncoder().encode('nop'));
    expect(() => readFile('missing.asm', false)).toThrow('No file missing.asm');
  });
});
