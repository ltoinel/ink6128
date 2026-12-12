import { describe, expect, it } from 'vitest';
import { MAX_TAPE_SEGMENTS, parseTzx } from '../src/tape/tzx';
import { MAX_FILE_BYTES, openMedium } from '../src/ui/file-kind';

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
