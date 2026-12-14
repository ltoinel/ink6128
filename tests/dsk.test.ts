import { describe, expect, it } from 'vitest';
import { autostartCommand, detectFormat, listFiles, parseDsk, sectorSize } from '../src/disk/dsk';
import {
  amsdosTrack,
  blankDataDisk,
  buildExtendedDsk,
  buildStandardDsk,
  directoryEntry,
  directorySector,
  type TrackSpec,
} from './helpers/dsk-builder';

const numbered = (r: number, data = new Uint8Array(512).fill(r)): TrackSpec[number] => ({ r, data });

/** A disk whose directory (first sector of the directory track) lists the given entries. */
function diskWithFiles(format: 'data' | 'system', ...entries: Uint8Array[]): Uint8Array {
  const first = format === 'data' ? 0xc1 : 0x41;
  const directoryTrack = format === 'data' ? 0 : 2;
  const tracks: TrackSpec[] = Array.from({ length: 40 }, () => amsdosTrack(first));
  tracks[directoryTrack][0] = { r: first, data: directorySector(...entries) };
  return buildExtendedDsk([tracks]);
}

describe('parseDsk', () => {
  it('reads an extended image, keeping each sector ID, status and size', () => {
    const bytes = buildExtendedDsk([
      [
        [
          { r: 0xc1, data: new Uint8Array(512).fill(1) },
          { r: 0x07, n: 3, st1: 0x20, st2: 0x40, data: new Uint8Array(1024).fill(2) },
          { c: 9, h: 1, r: 0x42, n: 6, data: new Uint8Array(100).fill(3) },
        ],
        [],
      ],
    ]);
    const disk = parseDsk(bytes);
    expect([disk.trackCount, disk.sides]).toEqual([2, 1]);
    const [a, b, c] = disk.tracks[0][0].sectors;
    expect([a.r, a.n, a.data.length, a.data[0]]).toEqual([0xc1, 2, 512, 1]);
    expect([b.r, b.n, b.st1, b.st2, b.data.length, b.data[0]]).toEqual([7, 3, 0x20, 0x40, 1024, 2]);
    expect([c.c, c.h, c.data.length, c.data[0]]).toEqual([9, 1, 100, 3]);
    expect(disk.tracks[0][1].sectors).toEqual([]);
  });

  it('reads a standard image with the track size from the header', () => {
    const disk = parseDsk(buildStandardDsk([amsdosTrack(0xc1), amsdosTrack(0xc1)]));
    expect(disk.trackCount).toBe(2);
    expect(disk.tracks[0][1].sectors.map((s) => s.r)).toEqual([
      0xc1, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9,
    ]);
    expect(disk.tracks[0][1].sectors[8].data.length).toBe(512);
  });

  it('reads both sides of a double-sided image', () => {
    const disk = parseDsk(buildExtendedDsk([[amsdosTrack(0xc1)], [amsdosTrack(0x01)]]));
    expect(disk.sides).toBe(2);
    expect(disk.tracks[1][0].sectors[0]).toMatchObject({ h: 1, r: 0x01 });
  });

  it('rejects files that are not disk images', () => {
    expect(() => parseDsk(new TextEncoder().encode('PK\u0003\u0004 not a disk'.padEnd(300)))).toThrow(
      /Not a CPC/,
    );
  });

  it('rejects truncated and corrupted images', () => {
    const bytes = blankDataDisk();
    expect(() => parseDsk(bytes.subarray(0, 0x400))).toThrow(/Truncated/);
    const corrupted = bytes.slice();
    corrupted[0x100] = 0;
    expect(() => parseDsk(corrupted)).toThrow(/Corrupted/);
    const badSides = bytes.slice();
    badSides[0x31] = 3;
    expect(() => parseDsk(badSides)).toThrow(/sides/);
  });

  it('rejects a file that stops inside the header', () => {
    const header = new TextEncoder().encode('MV - CPC');
    expect(() => parseDsk(header)).toThrow(/Truncated disk image header/);
    expect(() => parseDsk(blankDataDisk().subarray(0, 0x80))).toThrow(/Truncated/);
  });

  it('rejects a track table longer than the header, and too many sectors', () => {
    const tooManyTracks = blankDataDisk();
    tooManyTracks[0x30] = 0xff;
    expect(() => parseDsk(tooManyTracks)).toThrow(/Too many tracks/);
    const tooManySectors = blankDataDisk();
    tooManySectors[0x100 + 0x15] = 30;
    expect(() => parseDsk(tooManySectors)).toThrow(/Too many sectors/);
  });

  it('rejects sector data that runs past its track', () => {
    const bytes = buildExtendedDsk([[[{ r: 1 }]]]);
    bytes[0x100 + 0x18 + 7] = 0x10; // stored length &1000 in a &300-byte track
    expect(() => parseDsk(bytes)).toThrow(/Truncated sector data/);
  });

  it('reads an EXTENDED sector stored with no data, without taking the next ones', () => {
    const bytes = buildExtendedDsk([[[numbered(1, new Uint8Array(0)), numbered(2), numbered(3)]]]);
    const [a, b, c] = parseDsk(bytes).tracks[0][0].sectors;
    expect([a.data.length, b.data[0], c.data[0]]).toEqual([0, 2, 3]);
  });

  it('accepts a standard image whose last track stops after its last sector', () => {
    const tracks = [amsdosTrack(0xc1), amsdosTrack(0xc1)];
    const full = buildStandardDsk(tracks);
    // Declare a longer track size, as some tools do: the last track is then short.
    full[0x32] = 0x00;
    full[0x33] = 0x14;
    const twoTracks = new Uint8Array(0x100 + 0x1400 + 0x1300);
    twoTracks.set(full.subarray(0, 0x100));
    twoTracks.set(full.subarray(0x100, 0x1400), 0x100);
    twoTracks.set(full.subarray(0x1400, 0x2700), 0x1500);
    const disk = parseDsk(twoTracks);
    expect(disk.tracks[0][1].sectors[8].data.length).toBe(512);
    expect(() => parseDsk(twoTracks.subarray(0, twoTracks.length - 1))).toThrow(/Truncated sector data/);
  });

  it('computes sector sizes from the size code', () => {
    expect([sectorSize(0), sectorSize(2), sectorSize(3), sectorSize(8), sectorSize(9)]).toEqual([
      128, 512, 1024, 32768, 32768,
    ]);
  });
});

describe('AMSDOS disk contents', () => {
  it('detects the data and system formats', () => {
    expect(detectFormat(parseDsk(blankDataDisk()))).toBe('data');
    expect(detectFormat(parseDsk(diskWithFiles('system')))).toBe('system');
    expect(detectFormat(parseDsk(buildExtendedDsk([[amsdosTrack(0x01)]])))).toBe('unknown');
    expect(detectFormat(parseDsk(buildExtendedDsk([[[]]])))).toBe('unknown');
  });

  it('lists the files of user 0, once per file, without attribute bits', () => {
    const disk = diskWithFiles(
      'data',
      directoryEntry('GAME', 'BAS'),
      directoryEntry('GAME', 'BAS'), // second extent of the same file
      directoryEntry('LOADER', 'BIN', 0x80),
      directoryEntry('NOEXT', ''),
    );
    expect(listFiles(parseDsk(disk))).toEqual(['GAME.BAS', 'LOADER.BIN', 'NOEXT']);
  });

  it('ignores other users, deleted entries and garbage', () => {
    const otherUser = directoryEntry('SECRET', 'BAS');
    otherUser[0] = 1;
    const garbage = directoryEntry('', '');
    garbage.set([0x01, 0x02], 1);
    expect(listFiles(parseDsk(diskWithFiles('data', otherUser, garbage, directoryEntry('', ''))))).toEqual(
      [],
    );
  });

  it('reads the directory after the reserved tracks of a system disk', () => {
    expect(listFiles(parseDsk(diskWithFiles('system', directoryEntry('DISC', 'BIN'))))).toEqual(['DISC.BIN']);
  });

  it('has no files on a disk of unknown format', () => {
    expect(listFiles(parseDsk(buildExtendedDsk([[amsdosTrack(0x01)]])))).toEqual([]);
  });

  it.each<[string, Uint8Array[], 'data' | 'system', string | undefined]>([
    [
      'prefers a DISC program',
      [directoryEntry('MENU', 'BAS'), directoryEntry('DISC', '')],
      'data',
      'RUN"DISC',
    ],
    [
      'then a BASIC program',
      [directoryEntry('DATA', 'DAT'), directoryEntry('MENU', 'BAS')],
      'data',
      'RUN"MENU.BAS',
    ],
    [
      'then a binary',
      [directoryEntry('SCREEN', 'SCR'), directoryEntry('GAME', 'BIN')],
      'data',
      'RUN"GAME.BIN',
    ],
    ['boots CP/M from an empty system disk', [], 'system', '|CPM'],
    ['has nothing to run on an empty data disk', [], 'data', undefined],
  ])('suggests a start command: %s', (_case, entries, format, command) => {
    expect(autostartCommand(parseDsk(diskWithFiles(format, ...entries)))).toBe(command);
  });
});
