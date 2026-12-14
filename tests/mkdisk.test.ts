import { describe, expect, it } from 'vitest';
import { parseInput } from '../scripts/mkdisk';
import { FILE_TYPE } from '../src/disk/amsdos';

describe('the files given to npm run mkdisk', () => {
  it('read a binary load address and entry point after the @, in hexadecimal', () => {
    expect(parseInput('game.bin@4000,4010')).toEqual({
      path: 'game.bin',
      header: { type: FILE_TYPE.binary, load: 0x4000, exec: 0x4010 },
    });
    expect(parseInput('game.bin@&8000')).toEqual({
      path: 'game.bin',
      header: { type: FILE_TYPE.binary, load: 0x8000, exec: 0x8000 },
    });
  });

  it('keep a path holding an @ whole: only a last @ followed by addresses starts them', () => {
    expect(parseInput('me@home/game.bin@4000')).toEqual({
      path: 'me@home/game.bin',
      header: { type: FILE_TYPE.binary, load: 0x4000, exec: 0x4000 },
    });
    expect(parseInput('me@home/notes.txt')).toEqual({ path: 'me@home/notes.txt' });
    expect(parseInput('loader.bas')).toEqual({ path: 'loader.bas' });
  });

  it('refuse an address beyond the 64K the Z80 sees', () => {
    expect(() => parseInput('game.bin@10000')).toThrow(/Bad addresses/);
  });
});
