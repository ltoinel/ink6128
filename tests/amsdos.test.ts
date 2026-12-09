import { describe, expect, it } from 'vitest';
import {
  amsdosHeader,
  basicSource,
  deleteFile,
  FILE_TYPE,
  fileContents,
  readFile,
  writeFile,
} from '../src/disk/amsdos';
import { listFiles, parseDsk } from '../src/disk/dsk';
import { createBlankDisk, serializeDsk } from '../src/disk/dsk-writer';
import { buildExtendedDsk } from './helpers/dsk-builder';

const text = (bytes: Uint8Array | undefined): string => String.fromCharCode(...(bytes ?? []));

describe('AMSDOS file system', () => {
  it('writes an ASCII file that lists and reads back', () => {
    const disk = createBlankDisk();
    writeFile(disk, 'hello.bas', basicSource('10 PRINT "HI"'));
    expect(listFiles(disk)).toEqual(['HELLO.BAS']);
    expect(text(readFile(disk, 'HELLO.BAS')).replaceAll(String.fromCharCode(0x1a), '')).toBe(
      '10 PRINT "HI"\r\n',
    );
  });

  it('survives saving the disc to a .dsk file', () => {
    const disk = createBlankDisk('system');
    writeFile(disk, 'GAME', basicSource('10 CLS'));
    const copy = parseDsk(serializeDsk(disk));
    expect(listFiles(copy)).toEqual(['GAME']);
    expect(text(readFile(copy, 'game'))).toContain('10 CLS');
  });

  it('replaces a file of the same name and deletes files', () => {
    const disk = createBlankDisk();
    writeFile(disk, 'A.BAS', basicSource('10 REM ONE'));
    writeFile(disk, 'A.BAS', basicSource('10 REM TWO'));
    expect(listFiles(disk)).toEqual(['A.BAS']);
    expect(text(readFile(disk, 'A.BAS'))).toContain('TWO');
    deleteFile(disk, 'A.BAS');
    expect(listFiles(disk)).toEqual([]);
    expect(readFile(disk, 'A.BAS')).toBeUndefined();
  });

  it('spreads large files over several extents and blocks', () => {
    const disk = createBlankDisk();
    const data = Uint8Array.from({ length: 40_000 }, (_, i) => i & 0xff);
    writeFile(disk, 'BIG.BIN', data, { type: FILE_TYPE.binary, load: 0x4000, exec: 0x4000 });
    const back = readFile(disk, 'BIG.BIN');
    expect(back?.length).toBeGreaterThanOrEqual(40_128);
    expect(back?.subarray(128, 128 + data.length)).toEqual(data);
    writeFile(disk, 'SMALL', basicSource('10 END'));
    expect(listFiles(disk).sort()).toEqual(['BIG.BIN', 'SMALL']);
  });

  it('reports a full disc and a full directory', () => {
    expect(() => {
      writeFile(createBlankDisk(), 'HUGE', new Uint8Array(200_000));
    }).toThrow(/Disc full/);
    const disk = createBlankDisk();
    for (let i = 0; i < 64; i++) writeFile(disk, `F${i}`, new Uint8Array(1));
    expect(() => {
      writeFile(disk, 'ONE.MOR', new Uint8Array(1));
    }).toThrow(/Directory full/);
  });

  it('rejects invalid names and non-AMSDOS discs', () => {
    expect(() => {
      writeFile(createBlankDisk(), 'much-too-long.bas', new Uint8Array(1));
    }).toThrow(/Invalid AMSDOS file name/);
    const odd = parseDsk(buildExtendedDsk([[[{ r: 1 }]]]));
    expect(() => readFile(odd, 'A')).toThrow(/Not an AMSDOS disc/);
    const broken = createBlankDisk();
    broken.tracks[0][0].sectors.splice(2, 1);
    expect(() => readFile(broken, 'A')).toThrow(/missing/);
  });

  it('builds a header with type, addresses, length and checksum', () => {
    const header = amsdosHeader('X.BIN', 0x1234, { type: FILE_TYPE.binary, load: 0x4000 });
    expect(header[18]).toBe(2);
    expect(header[21] | (header[22] << 8)).toBe(0x4000);
    expect(header[24] | (header[25] << 8)).toBe(0x1234);
    expect(header[26] | (header[27] << 8)).toBe(0);
    const sum = header.subarray(0, 67).reduce((a, b) => a + b, 0);
    expect(header[67] | (header[68] << 8)).toBe(sum);
  });

  it('splits a file read back into its header and its data', () => {
    const disk = createBlankDisk();
    writeFile(disk, 'X.BIN', Uint8Array.of(1, 2, 3), { type: FILE_TYPE.binary, load: 0x4000, exec: 0x4001 });
    expect(fileContents(readFile(disk, 'X.BIN') ?? new Uint8Array())).toEqual({
      header: { type: FILE_TYPE.binary, load: 0x4000, exec: 0x4001 },
      data: Uint8Array.of(1, 2, 3),
    });
  });

  it('reads a file without a valid header as ASCII, up to its end-of-file mark', () => {
    const disk = createBlankDisk();
    writeFile(disk, 'A.BAS', basicSource('10 CLS'));
    expect(fileContents(readFile(disk, 'A.BAS') ?? new Uint8Array())).toEqual({
      data: Uint8Array.from('10 CLS\r\n', (c) => c.charCodeAt(0)),
    });
    // 128 zero bytes have a matching checksum, but are no header.
    expect(fileContents(new Uint8Array(130)).header).toBeUndefined();
    const corrupt = amsdosHeader('X.BIN', 1, { type: FILE_TYPE.binary, load: 0 });
    corrupt[67] ^= 1;
    expect(fileContents(corrupt).header).toBeUndefined();
  });

  it('numbers a listing that has no line numbers, and keeps numbered ones', () => {
    expect(text(basicSource('CLS\n\n  PRINT "A"\n'))).toBe('10 CLS\r\n20 PRINT "A"\r\n');
    expect(text(basicSource('5 CLS\r\n7 END'))).toBe('5 CLS\r\n7 END\r\n');
  });
});
