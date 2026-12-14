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
import { listFiles, parseDsk, type DiskImage } from '../src/disk/dsk';
import { createBlankDisk, formattedTrack, serializeDsk } from '../src/disk/dsk-writer';
import { buildExtendedDsk } from './helpers/dsk-builder';

const text = (bytes: Uint8Array | undefined): string => String.fromCharCode(...(bytes ?? []));

/** Directory entry `index` of a data disc: 16 entries per 512-byte sector, from sector &C1. */
function directoryEntry(disk: DiskImage, index: number): Uint8Array {
  const sector = disk.tracks[0][0].sectors.find((s) => s.r === 0xc1 + Math.floor(index / 16));
  if (!sector) throw new Error('No directory sector');
  return sector.data.subarray((index % 16) * 32, ((index % 16) + 1) * 32);
}

/** Gives directory entry `index` the 11 raw name characters, as another tool may write them. */
function renameEntry(disk: DiskImage, index: number, raw: string): void {
  directoryEntry(disk, index).set(
    Array.from(raw, (c) => c.charCodeAt(0)),
    1,
  );
}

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

  it('reads and deletes a file under any name the directory lists', () => {
    const disk = createBlankDisk();
    writeFile(disk, 'A.BAS', basicSource('10 REM PLUS'));
    writeFile(disk, 'B.BAS', basicSource('10 REM SPACE'));
    writeFile(disk, 'C', basicSource('10 REM INNER'));
    renameEntry(disk, 0, 'A+      BAS');
    renameEntry(disk, 1, ' X      BAS');
    renameEntry(disk, 2, 'MY FILE    ');
    expect(listFiles(disk)).toEqual(['A+.BAS', ' X.BAS', 'MY FILE']);
    expect(text(readFile(disk, 'A+.BAS'))).toContain('PLUS');
    expect(text(readFile(disk, ' x.bas'))).toContain('SPACE');
    // "MY FILE." is how the editor names a file without extension (see fileName).
    expect(text(readFile(disk, 'MY FILE.'))).toContain('INNER');
    expect(text(readFile(disk, 'MY FILE'))).toContain('INNER');
    expect(readFile(disk, 'A.BAS')).toBeUndefined();
    deleteFile(disk, 'A+.BAS');
    expect(listFiles(disk)).toEqual([' X.BAS', 'MY FILE']);
  });

  it('reports a directory entry pointing beyond the disc as a corrupted directory', () => {
    const disk = createBlankDisk();
    writeFile(disk, 'A.BAS', basicSource('10 END'));
    // A DATA disc has 180 blocks (DSM 179): block 200 is beyond its end.
    directoryEntry(disk, 0)[16] = 200;
    expect(() => readFile(disk, 'A.BAS')).toThrow(/Corrupted directory/);
    // An image with fewer tracks than its header says: block 100 is on track 22.
    directoryEntry(disk, 0)[16] = 100;
    disk.tracks[0].length = 20;
    expect(() => readFile(disk, 'A.BAS')).toThrow(/Track 22 missing/);
  });

  it('keeps the old copy when the new one does not fit, counting the space it frees', () => {
    const disk = createBlankDisk();
    // 178 free blocks (180 less the 2 of the directory); an ASCII file adds its end-of-file mark.
    const old = Uint8Array.from({ length: 10 * 1024 - 1 }, (_, i) => i & 0x7f);
    writeFile(disk, 'A.BIN', old);
    writeFile(disk, 'FILL', new Uint8Array(160 * 1024 - 1));
    // 8 blocks free, 18 once A.BIN is replaced: 20 do not fit.
    expect(() => {
      writeFile(disk, 'A.BIN', new Uint8Array(20 * 1024 - 1));
    }).toThrow(/Disc full/);
    expect(readFile(disk, 'A.BIN')?.subarray(0, old.length)).toEqual(old);
    const bigger = Uint8Array.from({ length: 18 * 1024 - 1 }, (_, i) => (i * 3) & 0x7f);
    writeFile(disk, 'A.BIN', bigger);
    expect(readFile(disk, 'A.BIN')?.subarray(0, bigger.length)).toEqual(bigger);
  });

  it('reports a full directory before writing anything', () => {
    const disk = createBlankDisk();
    for (let i = 0; i < 63; i++) writeFile(disk, `F${i}`, new Uint8Array(1));
    const before = serializeDsk(disk);
    // 20K needs two extents, so two directory entries: one is left.
    expect(() => {
      writeFile(disk, 'TWO.EXT', new Uint8Array(20 * 1024));
    }).toThrow(/Directory full/);
    const after = serializeDsk(disk);
    expect(after.length === before.length && after.every((byte, i) => byte === before[i])).toBe(true);
  });

  it('uses no more blocks than the AMSDOS parameter block declares on a larger image', () => {
    const disk = createBlankDisk();
    // An 80-track image in DATA format: AMSDOS still sees 180 blocks (DSM 179).
    for (let cylinder = 40; cylinder < 80; cylinder++) {
      disk.tracks[0].push(formattedTrack(Array.from({ length: 9 }, (_, i) => [cylinder, 0, 0xc1 + i, 2])));
    }
    disk.trackCount = 80;
    expect(() => {
      writeFile(disk, 'HUGE.BIN', new Uint8Array(300 * 1024));
    }).toThrow(/Disc full/);
    const data = Uint8Array.from({ length: 178 * 1024 - 1 }, (_, i) => (i >> 10) & 0x7f);
    writeFile(disk, 'FULL.BIN', data);
    expect(readFile(disk, 'FULL.BIN')?.subarray(0, data.length)).toEqual(data);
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
