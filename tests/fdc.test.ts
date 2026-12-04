import { beforeEach, describe, expect, it } from 'vitest';
import { parseDsk } from '../src/disk/dsk';
import { Fdc } from '../src/disk/fdc';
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
  const results = (): number[] => {
    const out: number[] = [];
    while (fdc.readStatus() === RESULT) out.push(fdc.readData());
    return out;
  };
  const readBytes = (): number[] => {
    const out: number[] = [];
    while (fdc.readStatus() === READING) out.push(fdc.readData());
    return out;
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
    expect(fdc.readStatus()).toBe(READING);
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
    expect(fdc.readStatus()).toBe(WRITING);
    for (let i = 0; i < 1024; i++) fdc.writeData(i & 0xff);
    expect(results()).toEqual([0x40, 0x80, 0x00, 0, 0, 0xc4, 2]);
    transfer(READ_DATA, 0xc3, 0xc3);
    const data = readBytes();
    expect([data[0], data[1], data[511]]).toEqual([0, 1, 0xff]);
  });

  it('writes deleted data marks', () => {
    transfer(WRITE_DELETED, 0xc1, 0xc1);
    for (let i = 0; i < 512; i++) fdc.writeData(0);
    results();
    transfer(READ_DATA, 0xc1, 0xc1);
    readBytes();
    expect(results()[2]).toBe(0x40);
  });

  it('refuses to format, reporting the disk as write protected', () => {
    send(FORMAT, 0, 2, 9, 0x52, 0xe5);
    expect(results().slice(0, 2)).toEqual([0x40, 0x02]);
  });

  it('ignores data reads and writes outside a transfer', () => {
    expect(fdc.readData()).toBe(0xff);
    transfer(READ_DATA, 0xc1, 0xc1);
    fdc.writeData(0x12); // ignored during a read
    expect(readBytes().length).toBe(512);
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
