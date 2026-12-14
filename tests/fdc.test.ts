import { beforeEach, describe, expect, it } from 'vitest';
import { parseDsk } from '../src/disk/dsk';
import { serializeDsk } from '../src/disk/dsk-writer';
import { BYTE_US, Fdc, REVOLUTION_US, type HeadStep } from '../src/disk/fdc';
import { amsdosTrack, buildExtendedDsk, type TrackSpec } from './helpers/dsk-builder';

// Main status register values.
const IDLE = 0x80;
const RESULT = 0xd0;
const READING = 0xf0;
const WRITING = 0xb0;

const SPECIFY = 0x03;
const SENSE_DRIVE = 0x04;
const WRITE_DATA = 0x45;
const READ_DATA = 0x46;
const RECALIBRATE = 0x07;
const SENSE_INTERRUPT = 0x08;
const WRITE_DELETED = 0x49;
const READ_ID = 0x4a;
const READ_DELETED = 0x4c;
const FORMAT = 0x4d;
const SEEK = 0x0f;
const READ_TRACK = 0x42;
/** Time step of the simulated rotation in the tests. */
const STEP_US = 8;

/** Sector filled with its own number, to check which sector was read. */
const numbered = (r: number, extra: Partial<TrackSpec[number]> = {}): TrackSpec[number] => ({
  r,
  data: new Uint8Array(512).fill(r),
  ...extra,
});

describe('Fdc', () => {
  let fdc: Fdc;

  const send = (...bytes: number[]): void => {
    for (const byte of bytes) fdc.writeData(byte);
  };
  /** Lets the disk turn while the controller waits for it (execution phase, no request). */
  const spin = (): number => {
    let us = 0;
    while ((fdc.readStatus() & 0xa0) === 0x20 && us < 3 * REVOLUTION_US) {
      fdc.advance(STEP_US);
      us += STEP_US;
    }
    return us;
  };
  const results = (): number[] => {
    spin();
    const out: number[] = [];
    while (fdc.readStatus() === RESULT) out.push(fdc.readData());
    return out;
  };
  const readBytes = (): number[] => {
    const out: number[] = [];
    while (spin() >= 0 && fdc.readStatus() === READING) out.push(fdc.readData());
    return out;
  };
  const writeBytes = (count: number, value: (i: number) => number): void => {
    for (let i = 0; i < count; i++) {
      spin();
      fdc.writeData(value(i));
    }
  };
  /** Issues a read/write command for sectors first..last on the current track. */
  const transfer = (command: number, first: number, last: number, track = 0, unitHead = 0): void => {
    send(command, unitHead, track, unitHead >> 2, first, 2, last, 0x2a, 0xff);
  };
  const insert = (sides: TrackSpec[][]): void => {
    fdc.insert(parseDsk(buildExtendedDsk(sides)));
    fdc.motorOn = true;
  };

  beforeEach(() => {
    fdc = new Fdc();
    insert([[[numbered(0xc1), numbered(0xc2), numbered(0xc3)], amsdosTrack(0xc1)]]);
  });

  it('is idle and ready for a command at power-on', () => {
    expect(fdc.readStatus()).toBe(IDLE);
    expect(fdc.readData()).toBe(0xff);
  });

  it('reports busy while a command is being received', () => {
    send(READ_DATA);
    expect(fdc.readStatus()).toBe(0x90);
  });

  it('accepts Specify without a result phase', () => {
    send(SPECIFY, 0xa1, 0x03);
    expect(fdc.readStatus()).toBe(IDLE);
  });

  it('reads sectors up to EOT and ends with "end of cylinder", as on a CPC', () => {
    transfer(READ_DATA, 0xc1, 0xc2);
    const data = readBytes();
    expect(data.length).toBe(1024);
    expect([data[0], data[511], data[512], data[1023]]).toEqual([0xc1, 0xc1, 0xc2, 0xc2]);
    expect(results()).toEqual([0x40, 0x80, 0x00, 0, 0, 0xc3, 2]);
    expect(fdc.readStatus()).toBe(IDLE);
  });

  it('reports "no data" for a sector that is not on the track', () => {
    transfer(READ_DATA, 0xc9, 0xc9);
    expect(results()).toEqual([0x40, 0x04, 0x00, 0, 0, 0xc9, 2]);
  });

  it('reports "missing address mark" on an unformatted track', () => {
    insert([[[]]]);
    transfer(READ_DATA, 0xc1, 0xc1);
    expect(results()[1]).toBe(0x01);
  });

  it('reports "not ready" without a disk or with the motor off', () => {
    fdc.motorOn = false;
    transfer(READ_DATA, 0xc1, 0xc1);
    expect(results()[0]).toBe(0x48);
    fdc.motorOn = true;
    fdc.insert(undefined);
    expect(fdc.hasDisk()).toBe(false);
    send(READ_ID, 0);
    expect(results().slice(0, 2)).toEqual([0x48, 0x01]);
  });

  it('seeks and reports the new cylinder through Sense Interrupt Status', () => {
    send(SEEK, 0, 1);
    expect(fdc.readStatus()).toBe(IDLE);
    send(SENSE_INTERRUPT);
    expect(results()).toEqual([0x20, 1]);
    transfer(READ_DATA, 0xc1, 0xc1, 1);
    expect(readBytes()[0]).toBe(0xe5);
  });

  it('recalibrates to track 0', () => {
    send(SEEK, 0, 1);
    send(SENSE_INTERRUPT);
    results();
    send(RECALIBRATE, 0);
    send(SENSE_INTERRUPT);
    expect(results()).toEqual([0x20, 0]);
  });

  it('reports one head step per track moved, at the step rate set by Specify', () => {
    const steps: HeadStep[] = [];
    fdc.onHeadStep = (step) => steps.push(step);
    // AMSDOS's SPECIFY &A1: SRT 10, (16 - 10) ms at 8 MHz, doubled by the CPC's 4 MHz FDC clock.
    send(SPECIFY, 0xa1, 0x03);
    send(SEEK, 0, 10);
    send(SEEK, 0, 4);
    send(SPECIFY, 0xf1, 0x03); // SRT 15: the fastest rate, 2 ms a track on a CPC
    send(SEEK, 1, 3);
    expect(steps).toEqual([
      { drive: 0, tracks: 10, stepUs: 12_000 },
      { drive: 0, tracks: 6, stepUs: 12_000 },
      { drive: 1, tracks: 3, stepUs: 2_000 },
    ]);
  });

  it('steps the head back to track 0 on Recalibrate, and not at all when it is there', () => {
    const steps: HeadStep[] = [];
    fdc.onHeadStep = (step) => steps.push(step);
    send(RECALIBRATE, 0);
    send(SEEK, 0, 7);
    send(SEEK, 0, 7);
    send(RECALIBRATE, 0);
    expect(steps.map((step) => step.tracks)).toEqual([7, 7]);
    // Before any Specify, the rate AMSDOS sets: 12 ms a track.
    expect(steps[0].stepUs).toBe(12_000);
  });

  it('answers Sense Interrupt Status with "invalid" when nothing happened', () => {
    send(SENSE_INTERRUPT);
    expect(results()).toEqual([0x80]);
  });

  it('flags a seek on an empty drive as not ready', () => {
    send(SEEK, 1, 5);
    send(SENSE_INTERRUPT);
    expect(results()).toEqual([0x20 | 0x40 | 0x08 | 1, 5]);
  });

  it('rejects unknown commands', () => {
    send(0x1f);
    expect(results()).toEqual([0x80]);
  });

  it('describes the drive with Sense Drive Status', () => {
    send(SENSE_DRIVE, 0);
    expect(results()).toEqual([0x20 | 0x10]); // ready, track 0
    insert([[amsdosTrack(0xc1)], [amsdosTrack(0xc1)]]);
    send(SEEK, 0, 0);
    send(SENSE_DRIVE, 4);
    expect(results()).toEqual([0x20 | 0x10 | 0x08 | 0x04]); // two-sided, head 1
    send(SENSE_DRIVE, 1);
    expect(results()).toEqual([0x10 | 1]); // drive B: empty
  });

  it('returns the sector IDs in rotation order with Read ID', () => {
    const ids: number[] = [];
    for (let i = 0; i < 4; i++) {
      send(READ_ID, 0);
      ids.push(results()[5]);
    }
    expect(ids).toEqual([0xc1, 0xc2, 0xc3, 0xc1]);
  });

  it('stops after a deleted sector read with Read Data and sets Control Mark', () => {
    insert([[[numbered(1), numbered(2, { st2: 0x40 }), numbered(3)]]]);
    transfer(READ_DATA, 1, 3);
    expect(readBytes().length).toBe(1024);
    expect(results()).toEqual([0x00, 0x00, 0x40, 0, 0, 2, 2]);
  });

  it('skips deleted sectors when SK is set', () => {
    insert([[[numbered(1), numbered(2, { st2: 0x40 }), numbered(3)]]]);
    transfer(READ_DATA | 0x20, 1, 3);
    const data = readBytes();
    expect([data.length, data[0], data[512]]).toEqual([1024, 1, 3]);
    expect(results().slice(0, 3)).toEqual([0x40, 0x80, 0x40]);
  });

  it('reads deleted sectors with Read Deleted Data, as copy protections do', () => {
    insert([[[numbered(1, { n: 3, st2: 0x40, data: new Uint8Array(1024).fill(7) })]]]);
    send(READ_DELETED, 0, 0, 0, 1, 3, 1, 0x2a, 0xff);
    const data = readBytes();
    expect([data.length, data[1023]]).toEqual([1024, 7]);
    expect(results().slice(0, 3)).toEqual([0x40, 0x80, 0x00]);
  });

  it('reports the CRC errors recorded in the image and stops', () => {
    insert([[[numbered(1, { st1: 0x20, st2: 0x20 }), numbered(2)]]]);
    transfer(READ_DATA, 1, 2);
    expect(readBytes().length).toBe(512);
    expect(results().slice(0, 3)).toEqual([0x40, 0x20, 0x20]);
  });

  it('continues on side 1 in multi-track mode', () => {
    insert([[[numbered(1)]], [[numbered(1, { h: 1, data: new Uint8Array(512).fill(9) })]]]);
    send(READ_DATA | 0x80, 0, 0, 0, 1, 2, 1, 0x2a, 0xff);
    const data = readBytes();
    expect([data.length, data[0], data[512]]).toEqual([1024, 1, 9]);
  });

  it('reads a whole track in physical order with Read Track', () => {
    insert([[[numbered(5), numbered(3), numbered(9)]]]);
    transfer(READ_TRACK, 1, 0xff);
    const data = readBytes();
    expect([data.length, data[0], data[512], data[1024]]).toEqual([1536, 5, 3, 9]);
    expect(results()[1]).toBe(0x80);
  });

  it('writes sectors and reads them back', () => {
    transfer(WRITE_DATA, 0xc2, 0xc3);
    writeBytes(1024, (i) => i & 0xff);
    expect(results()).toEqual([0x40, 0x80, 0x00, 0, 0, 0xc4, 2]);
    transfer(READ_DATA, 0xc3, 0xc3);
    const data = readBytes();
    expect([data[0], data[1], data[511]]).toEqual([0, 1, 0xff]);
  });

  it('writes deleted data marks', () => {
    transfer(WRITE_DELETED, 0xc1, 0xc1);
    writeBytes(512, () => 0);
    results();
    transfer(READ_DATA, 0xc1, 0xc1);
    readBytes();
    expect(results()[2]).toBe(0x40);
  });

  it('formats a track with the sector IDs sent by the CPU', () => {
    const written: number[] = [];
    fdc.onWrite = (drive) => written.push(drive);
    send(FORMAT, 0, 2, 2, 0x52, 0x11);
    expect(fdc.readStatus()).toBe(WRITING);
    send(0, 0, 0x41, 2, 0, 0, 0x42, 2);
    expect(results()).toEqual([0, 0, 0, 0, 0, 0x42, 2]);
    expect(written).toEqual([0]);
    transfer(READ_DATA, 0x41, 0x41);
    expect(new Set(readBytes())).toEqual(new Set([0x11]));
  });

  it('formats past the end of the image, growing it', () => {
    send(SEEK, 0, 5);
    results();
    send(FORMAT, 0, 2, 1, 0x52, 0xe5);
    send(5, 0, 0xc1, 2);
    results();
    const disk = fdc.disk();
    expect(disk?.trackCount).toBe(6);
    expect(disk?.tracks[0][3].sectors).toEqual([]);
    expect(disk?.tracks[0][5].sectors[0].c).toBe(5);
  });

  it('formats a track with no sector', () => {
    send(FORMAT, 0, 2, 0, 0x52, 0xe5);
    expect(results()[0]).toBe(0);
    expect(fdc.disk()?.tracks[0][0].sectors).toEqual([]);
  });

  it('cannot format without a disk', () => {
    fdc.insert(undefined);
    send(FORMAT, 0, 2, 9, 0x52, 0xe5);
    expect(results()[0]).toBe(0x48);
  });

  it('refuses writes and formats on a write-protected disk', () => {
    const disk = fdc.disk();
    if (disk) disk.writeProtected = true;
    send(SENSE_DRIVE, 0);
    expect(results()[0] & 0x40).toBe(0x40);
    transfer(WRITE_DATA, 0xc1, 0xc1);
    expect(results().slice(0, 2)).toEqual([0x40, 0x02]);
    send(FORMAT, 0, 2, 9, 0x52, 0xe5);
    expect(results().slice(0, 2)).toEqual([0x40, 0x02]);
  });

  it('returns a different version of a weak sector at each read', () => {
    const weak = new Uint8Array(1024);
    weak.fill(1, 0, 512).fill(2, 512);
    insert([[[{ r: 1, data: weak, st1: 0x20, st2: 0x20 }]]]);
    const firstBytes: number[] = [];
    for (let i = 0; i < 3; i++) {
      transfer(READ_DATA, 1, 1);
      firstBytes.push(readBytes()[0]);
      results();
    }
    expect(firstBytes).toEqual([1, 2, 1]);
  });

  it('makes a weak sector stable once it has been rewritten', () => {
    const weak = new Uint8Array(1024).fill(1, 0, 512);
    insert([[[{ r: 1, data: weak }]]]);
    transfer(WRITE_DATA, 1, 1);
    writeBytes(512, () => 7);
    results();
    expect(fdc.disk()?.tracks[0][0].sectors[0].copies).toBeUndefined();
  });

  it('turns the disk with time: Read ID returns the sector under the head', () => {
    fdc.advance(REVOLUTION_US / 2); // half a turn: the head is over the second of three sectors
    send(READ_ID, 0);
    expect(results()[5]).toBe(0xc3);
    fdc.motorOn = false;
    fdc.advance(REVOLUTION_US / 3); // the disk stops with the motor
    fdc.motorOn = true;
    send(READ_ID, 0);
    expect(results()[5]).toBe(0xc1);
  });

  it('waits for the sector to come under the head, then delivers a byte every 32 µs', () => {
    // Three sectors: c2 starts a third of a turn after the index.
    transfer(READ_DATA, 0xc2, 0xc2);
    expect(fdc.readStatus()).toBe(0x70); // execution, no request yet
    const latency = spin();
    expect(latency).toBeGreaterThan(REVOLUTION_US / 3);
    expect(latency).toBeLessThan(REVOLUTION_US / 3 + 2000);
    expect(fdc.readData()).toBe(0xc2);
    expect(fdc.readStatus()).toBe(0x70); // the next byte is not there yet
    expect(fdc.readData()).toBe(0xff); // and reading anyway gets nothing
    expect(spin()).toBe(BYTE_US);
    readBytes();
    results();
  });

  it('delivers bytes at the disk rate even when the CPU takes each one late', () => {
    // Nine sectors in order, as fast loaders format their tracks. The CPU polls
    // every 24 µs, so it takes each byte up to 24 µs after it is ready; the next
    // byte still comes 32 µs after the previous one passed under the head, and
    // the whole track is read in one turn (it took one turn per sector when the
    // lateness added up, every sector ending just past the start of the next).
    const POLL_US = 24;
    /** The machine turns the disk after each instruction, a few µs at a time. */
    const INSTRUCTION_US = 4;
    const sectors = Array.from({ length: 9 }, (_, i) => numbered(0xc1 + i));
    insert([[sectors]]);
    transfer(READ_DATA, 0xc1, 0xc9);
    const read: number[] = [];
    let us = 0;
    while (fdc.readStatus() !== RESULT && us < 10 * REVOLUTION_US) {
      fdc.advance(INSTRUCTION_US);
      us += INSTRUCTION_US;
      if (us % POLL_US === 0 && fdc.readStatus() === READING) read.push(fdc.readData());
    }
    expect(read).toHaveLength(9 * 512);
    expect(read[512 * 8]).toBe(0xc9);
    expect(us).toBeLessThan(REVOLUTION_US);
    expect(us).toBeGreaterThan(9 * 512 * BYTE_US);
  });

  it('gives up on a missing sector at the second index pulse', () => {
    fdc.advance(REVOLUTION_US / 4);
    transfer(READ_DATA, 0xc9, 0xc9);
    const time = spin();
    expect(time).toBeGreaterThanOrEqual((7 * REVOLUTION_US) / 4);
    expect(time).toBeLessThan((7 * REVOLUTION_US) / 4 + STEP_US);
    expect(results().slice(0, 3)).toEqual([0x40, 0x04, 0x00]);
  });

  it('takes the time of the ID field for Read ID', () => {
    send(READ_ID, 0);
    expect(spin()).toBeGreaterThan(0);
    expect(results()[5]).toBe(0xc1);
  });

  it('matches the whole sector ID: C, H, R and N', () => {
    insert([
      [[numbered(1, { c: 5 }), numbered(2, { n: 3, data: new Uint8Array(1024) }), numbered(3, { c: 0xff })]],
    ]);
    transfer(READ_DATA, 2, 2); // N=2 asked, the sector has N=3
    expect(results().slice(0, 3)).toEqual([0x40, 0x04, 0x00]);
    transfer(READ_DATA, 1, 1); // cylinder 0 asked, the ID says 5
    expect(results().slice(0, 3)).toEqual([0x40, 0x04, 0x10]);
    transfer(READ_DATA, 3, 3); // the ID says cylinder &FF
    expect(results().slice(0, 3)).toEqual([0x40, 0x04, 0x12]);
    send(READ_DATA, 0, 5, 0, 1, 2, 1, 0x2a, 0xff);
    expect(readBytes()[0]).toBe(1);
  });

  it('does not turn the disk, or find a sector, with the motor off', () => {
    transfer(READ_DATA, 0xc2, 0xc2);
    fdc.motorOn = false;
    fdc.advance(REVOLUTION_US);
    expect(fdc.readStatus()).toBe(0x70);
    fdc.motorOn = true;
    expect(readBytes().length).toBe(512);
  });

  it('ignores data reads and writes outside a transfer', () => {
    expect(fdc.readData()).toBe(0xff);
    transfer(READ_DATA, 0xc1, 0xc1);
    fdc.writeData(0x12); // ignored during a read
    expect(readBytes().length).toBe(512);
  });

  it('writes every sector over deleted data marks, and leaves normal marks', () => {
    insert([[[numbered(1, { st2: 0x40 }), numbered(2, { st2: 0x40 }), numbered(3, { st2: 0x40 })]]]);
    transfer(WRITE_DATA, 1, 3);
    writeBytes(1536, () => 0x55);
    // Ends at EOT as any multi-sector write on a CPC, without Control Mark.
    expect(results()).toEqual([0x40, 0x80, 0x00, 0, 0, 4, 2]);
    expect(fdc.disk()?.tracks[0][0].sectors.map((s) => [s.st2, s.data[0]])).toEqual([
      [0, 0x55],
      [0, 0x55],
      [0, 0x55],
    ]);
    transfer(READ_DATA, 1, 3);
    expect(readBytes()).toHaveLength(1536);
    expect(results().slice(0, 3)).toEqual([0x40, 0x80, 0x00]);
  });

  it('writes deleted data marks over normal sectors without stopping', () => {
    transfer(WRITE_DELETED, 0xc1, 0xc3);
    writeBytes(1536, () => 0);
    expect(results().slice(0, 3)).toEqual([0x40, 0x80, 0x00]);
    expect(fdc.disk()?.tracks[0][0].sectors.map((s) => s.st2)).toEqual([0x40, 0x40, 0x40]);
  });

  it('replaces a sector recorded with a data CRC error, which then reads without error', () => {
    insert([[[numbered(1, { st1: 0x20, st2: 0x20 }), numbered(2)]]]);
    transfer(WRITE_DATA, 1, 2);
    writeBytes(1024, () => 7);
    expect(results().slice(0, 3)).toEqual([0x40, 0x80, 0x00]);
    transfer(READ_DATA, 1, 2);
    expect(readBytes()).toHaveLength(1024);
    expect(results().slice(0, 3)).toEqual([0x40, 0x80, 0x00]);
  });

  it('does not write a sector whose ID field has a CRC error', () => {
    insert([[[numbered(1, { st1: 0x20 })]]]);
    transfer(WRITE_DATA, 1, 1);
    writeBytes(512, () => 7);
    expect(results().slice(0, 2)).toEqual([0x40, 0x20]);
  });

  it('reads the whole track with Read Track despite a CRC error, and reports it', () => {
    insert([[[numbered(5), numbered(3, { st1: 0x20, st2: 0x20 }), numbered(9)]]]);
    transfer(READ_TRACK, 1, 0xff);
    const data = readBytes();
    expect([data.length, data[1024]]).toEqual([1536, 9]);
    expect(results().slice(0, 3)).toEqual([0x40, 0x80 | 0x20, 0x20]);
  });

  it('keeps one seek end per drive, however many seeks were made', () => {
    for (let track = 1; track <= 5; track++) send(SEEK, 0, track);
    send(SEEK, 1, 2);
    send(SEEK, 0, 6);
    send(SENSE_INTERRUPT);
    expect(results()).toEqual([0x20, 6]);
    send(SENSE_INTERRUPT);
    expect(results()).toEqual([0x20 | 0x40 | 0x08 | 1, 2]); // drive B is empty
    send(SENSE_INTERRUPT);
    expect(results()).toEqual([0x80]);
  });

  it('gives up Recalibrate after 77 steps with Equipment Check, as the µPD765 does', () => {
    const steps: HeadStep[] = [];
    fdc.onHeadStep = (step) => steps.push(step);
    send(SEEK, 0, 79);
    send(SENSE_INTERRUPT);
    results();
    send(RECALIBRATE, 0);
    send(SENSE_INTERRUPT);
    expect(results()).toEqual([0x40 | 0x20 | 0x10, 2]);
    send(RECALIBRATE, 0);
    send(SENSE_INTERRUPT);
    expect(results()).toEqual([0x20, 0]);
    expect(steps.map((step) => step.tracks)).toEqual([79, 77, 2]);
  });

  it('answers commands on an image without tracks as on an unformatted disc', () => {
    fdc.insert(parseDsk(buildExtendedDsk([[]])));
    send(READ_ID, 0);
    expect(results().slice(0, 2)).toEqual([0x40, 0x01]);
    transfer(READ_DATA, 0xc1, 0xc1);
    expect(results().slice(0, 2)).toEqual([0x40, 0x01]);
  });

  it('keeps a formatted track within what a double density track holds', () => {
    // N=8 (32 KB) asked for 255 sectors: 29 IDs fit in a .DSK track, 6250 bytes on the disc.
    send(FORMAT, 0, 8, 0xff, 0x52, 0xe5);
    for (let r = 0; r < 0xff; r++) send(0, 0, r, 8);
    expect(results().slice(0, 3)).toEqual([0, 0, 0]);
    const sectors = fdc.disk()?.tracks[0][0].sectors ?? [];
    expect(sectors).toHaveLength(29);
    expect(sectors.reduce((total, s) => total + s.data.length, 0)).toBe(6250);
    const disk = fdc.disk();
    if (disk) expect(serializeDsk(disk).length).toBeGreaterThan(0x100);
  });

  it('returns to idle on reset', () => {
    transfer(READ_DATA, 0xc1, 0xc1);
    send(SEEK, 0, 1);
    fdc.reset();
    expect(fdc.readStatus()).toBe(IDLE);
    expect(fdc.motorOn).toBe(false);
    fdc.motorOn = true;
    send(SENSE_DRIVE, 0);
    expect(results()[0] & 0x10).toBe(0x10); // back on track 0
  });
});
