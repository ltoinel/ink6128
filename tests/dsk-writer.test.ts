import { describe, expect, it } from 'vitest';
import { detectFormat, listFiles, parseDsk } from '../src/disk/dsk';
import { TRACK_CAPACITY, createBlankDisk, formattedTrack, serializeDsk } from '../src/disk/dsk-writer';
import { buildExtendedDsk, buildStandardDsk, amsdosTrack } from './helpers/dsk-builder';

describe('DSK writer', () => {
  it('creates blank AMSDOS data and system discs', () => {
    const data = createBlankDisk();
    expect(data.trackCount).toBe(40);
    expect(detectFormat(data)).toBe('data');
    expect(data.tracks[0][39].sectors.map((s) => s.r)).toEqual([
      0xc1, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9,
    ]);
    expect(data.tracks[0][39].sectors[0].c).toBe(39);
    expect(listFiles(data)).toEqual([]);
    expect(detectFormat(createBlankDisk('system'))).toBe('system');
  });

  it('round-trips a disc through the extended format', () => {
    const original = createBlankDisk();
    original.tracks[0][0].sectors[0].data[0] = 0x42;
    original.tracks[0][1].sectors[3].st2 = 0x40;
    const copy = parseDsk(serializeDsk(original));
    expect(copy.trackCount).toBe(40);
    expect(copy.tracks[0][0].sectors[0].data[0]).toBe(0x42);
    expect(copy.tracks[0][1].sectors[3].st2).toBe(0x40);
    expect(copy.tracks[0][5].sectors.length).toBe(9);
  });

  it('converts a standard image, keeping unformatted tracks and both sides', () => {
    const standard = parseDsk(buildStandardDsk([amsdosTrack(0xc1), amsdosTrack(0xc1)]));
    expect(parseDsk(serializeDsk(standard)).tracks[0][1].sectors.length).toBe(9);

    const twoSided = parseDsk(
      buildExtendedDsk([
        [amsdosTrack(1), []],
        [amsdosTrack(1), amsdosTrack(1)],
      ]),
    );
    const copy = parseDsk(serializeDsk(twoSided));
    expect(copy.sides).toBe(2);
    expect(copy.tracks[0][1].sectors).toEqual([]);
    expect(copy.tracks[1][1].sectors.length).toBe(9);
  });

  it('keeps every version of a weak sector', () => {
    const weak = new Uint8Array(1536).fill(1, 0, 512).fill(2, 512, 1024).fill(3, 1024);
    const disk = parseDsk(buildExtendedDsk([[[{ r: 1, data: weak }]]]));
    const sector = disk.tracks[0][0].sectors[0];
    expect(sector.copies?.map((c) => c[0])).toEqual([1, 2, 3]);
    expect(sector.data[0]).toBe(1);
    const copy = parseDsk(serializeDsk(disk));
    expect(copy.tracks[0][0].sectors[0].copies?.length).toBe(3);
  });

  it('round-trips a sector stored with no data', () => {
    const bytes = buildExtendedDsk([[[{ r: 1, data: new Uint8Array(0) }, { r: 2 }]]]);
    const disk = parseDsk(bytes);
    expect(serializeDsk(disk).subarray(0x100)).toEqual(bytes.subarray(0x100));
    expect(parseDsk(serializeDsk(disk)).tracks[0][0].sectors.map((s) => s.data.length)).toEqual([0, 512]);
  });

  it('refuses to save a track the format cannot hold, rather than a corrupt image', () => {
    const tooManySectors = createBlankDisk();
    tooManySectors.tracks[0][3] = {
      sectors: Array.from({ length: 30 }, (_, r) => ({
        c: 3,
        h: 0,
        r,
        n: 0,
        st1: 0,
        st2: 0,
        data: new Uint8Array(128),
      })),
    };
    expect(() => serializeDsk(tooManySectors)).toThrow(/30 sectors/);
    const tooBig = createBlankDisk();
    tooBig.tracks[0][1] = {
      sectors: [0, 1].map((r) => ({ c: 1, h: 0, r, n: 8, st1: 0, st2: 0, data: new Uint8Array(0x8000) })),
    };
    expect(() => serializeDsk(tooBig)).toThrow(/more than a .DSK track holds/);
    const tooManyTracks = createBlankDisk();
    tooManyTracks.trackCount = 0x100;
    expect(() => serializeDsk(tooManyTracks)).toThrow(/tracks/);
  });

  it('keeps a formatted track to 29 sectors and what a double density track holds', () => {
    expect(TRACK_CAPACITY).toBe(6250);
    const track = formattedTrack(Array.from({ length: 40 }, (_, r) => [0, 0, r, 6]));
    // An 8 KB sector is cut short at 6250 bytes, the next ones keep only their ID.
    expect(track.sectors.map((s) => s.data.length)).toEqual([6250, ...Array<number>(28).fill(0)]);
  });

  it('formats tracks with the requested IDs and filler', () => {
    const track = formattedTrack([[3, 0, 0x41, 1]], 0x00);
    expect(track.sectors[0]).toMatchObject({ c: 3, r: 0x41, n: 1 });
    expect(track.sectors[0].data.length).toBe(256);
    expect(track.sectors[0].data.every((b) => b === 0)).toBe(true);
  });
});
