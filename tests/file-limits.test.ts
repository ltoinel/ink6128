import { describe, expect, it } from 'vitest';
import { MAX_TAPE_SEGMENTS, parseTzx } from '../src/tape/tzx';
import { errorText } from '../src/ui/fetch';
import { MAX_FILE_BYTES, openMedium, openOrReport, snapshotFileName } from '../src/ui/file-kind';
import { discImageName } from '../src/ui/basic-files';

/** A TZX header followed by `count` pure tone blocks (&12) of 65535 pulses: 5 bytes each. */
function toneTape(count: number): Uint8Array {
  const header = [...new TextEncoder().encode('ZXTape!'), 0x1a, 1, 20];
  const tone = [0x12, 0x78, 0x08, 0xff, 0xff];
  return Uint8Array.from([...header, ...Array.from({ length: count }, () => tone).flat()]);
}

describe('a crafted tape', () => {
  it('is read while it stays under the limit', () => {
    const tape = parseTzx(toneTape(4));
    expect(tape.durations.length).toBe(4 * 0xffff);
    expect(tape.levels.length).toBe(4 * 0xffff);
    expect(tape.durations[0]).toBe(Math.round((0x0878 * 4) / 3.5));
  });

  it('is refused when its few bytes ask for more pulses than any tape holds', () => {
    // 1.3 KB asking for 17 million pulses.
    const blocks = Math.ceil(MAX_TAPE_SEGMENTS / 0xffff) + 1;
    expect(() => parseTzx(toneTape(blocks))).toThrow(/Tape too long/);
  });
});

describe('the size of an opened file', () => {
  const parse = (bytes: Uint8Array): number => bytes.length;

  it('is refused unread above the limit, with a translated reason', async () => {
    const huge = { size: MAX_FILE_BYTES.disc + 1, arrayBuffer: () => Promise.reject(new Error('read')) };
    expect(await openMedium(huge as unknown as Blob, parse, MAX_FILE_BYTES.disc)).toEqual({
      refused: 'it is larger than 8 MB, too large for a CPC file',
    });
  });

  it('is read up to the limit', async () => {
    const file = new Blob([new Uint8Array(1000)]);
    expect(await openMedium(file, parse, 1000)).toEqual({ medium: 1000 });
  });

  it('allows every real disc, tape and snapshot', () => {
    // An 84-track double-sided extended .DSK is about 1 MB; a 128K snapshot is 131 328 bytes.
    expect(MAX_FILE_BYTES.disc).toBeGreaterThan(84 * 2 * (256 + 9 * 512 * 2));
    expect(MAX_FILE_BYTES.snapshot).toBeGreaterThan(256 + 128 * 1024);
    expect(MAX_FILE_BYTES.tape).toBeGreaterThanOrEqual(MAX_FILE_BYTES.disc);
  });
});

describe('a file opened for a drive, the deck or a snapshot', () => {
  it('gives the medium and says nothing when it can be read', async () => {
    const said: string[] = [];
    const file = new File([new Uint8Array(3)], 'game.dsk');
    expect(
      await openOrReport(
        file,
        (bytes) => bytes.length,
        10,
        (text) => said.push(text),
      ),
    ).toBe(3);
    expect(said).toEqual([]);
  });

  it('says which file was refused and why, and gives nothing', async () => {
    const said: string[] = [];
    const file = new File([new Uint8Array(3)], 'photo.dsk');
    const parse = (bytes: Uint8Array): number => {
      throw new Error(`not a disc image (${bytes.length} bytes)`);
    };
    const opened = await openOrReport(file, parse, 10, (text) => said.push(text));
    expect(opened).toBeUndefined();
    expect(said).toHaveLength(1);
    expect(said[0]).toContain('photo.dsk');
    expect(said[0]).toContain('not a disc image');
  });

  it('reads the message of anything thrown', () => {
    expect(errorText(new Error('broken'))).toBe('broken');
    expect(errorText('plain')).toBe('plain');
  });
});

describe('the names of the files saved to the computer', () => {
  it('names a snapshot after the moment it was taken, without characters some systems refuse', () => {
    expect(snapshotFileName(new Date('2026-12-12T23:05:09.123Z'))).toBe('ink6128-2026-12-12T23-05-09.sna');
  });

  it('names the disc of an edited program after the program, in lower case', () => {
    expect(discImageName('PROGRAM.BAS')).toBe('program.dsk');
    expect(discImageName('GAME')).toBe('game.dsk');
  });
});
