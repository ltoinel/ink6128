import { sectorSize, type DiskImage, type Sector, type Track } from './dsk';
import { formattedTrack } from './dsk-writer';

/** Main status register bits. */
const MSR_REQUEST_FOR_MASTER = 0x80;
const MSR_DATA_TO_CPU = 0x40;
const MSR_EXECUTION = 0x20;
const MSR_BUSY = 0x10;

/** Status register 0: interrupt code (bits 7-6) and flags. */
const ST0_ABNORMAL = 0x40;
const ST0_INVALID = 0x80;
const ST0_SEEK_END = 0x20;
/** Recalibrate gave up before the drive signalled track 0. */
const ST0_EQUIPMENT_CHECK = 0x10;
const ST0_NOT_READY = 0x08;
/** Status register 1. */
const ST1_END_OF_CYLINDER = 0x80;
/** CRC error in the ID field, or in the data field when ST2 has Data Error in Data Field too. */
const ST1_DATA_ERROR = 0x20;
const ST1_NO_DATA = 0x04;
const ST1_MISSING_ADDRESS_MARK = 0x01;
const ST1_NOT_WRITABLE = 0x02;
/** Status register 2: the sector carries a deleted data address mark. */
const ST2_CONTROL_MARK = 0x40;
const ST2_DATA_ERROR_IN_DATA_FIELD = 0x20;
/** Status register 2: the sector was found with another cylinder number in its ID (0xFF: bad cylinder). */
const ST2_WRONG_CYLINDER = 0x10;
const ST2_BAD_CYLINDER = 0x02;
/** Status register 3 (drive status). */
const ST3_WRITE_PROTECTED = 0x40;
const ST3_READY = 0x20;
const ST3_TRACK_0 = 0x10;
const ST3_TWO_SIDED = 0x08;

/** Command byte flags. */
const CMD_MULTI_TRACK = 0x80;
const CMD_SKIP_DELETED = 0x20;
const CMD_CODE_MASK = 0x1f;

const COMMAND = {
  ReadTrack: 0x02,
  Specify: 0x03,
  SenseDriveStatus: 0x04,
  WriteData: 0x05,
  ReadData: 0x06,
  Recalibrate: 0x07,
  SenseInterruptStatus: 0x08,
  WriteDeletedData: 0x09,
  ReadId: 0x0a,
  ReadDeletedData: 0x0c,
  FormatTrack: 0x0d,
  Seek: 0x0f,
} as const;

/** Total length (command byte included) of each command. */
const COMMAND_LENGTH: Partial<Record<number, number>> = {
  [COMMAND.ReadTrack]: 9,
  [COMMAND.Specify]: 3,
  [COMMAND.SenseDriveStatus]: 2,
  [COMMAND.WriteData]: 9,
  [COMMAND.ReadData]: 9,
  [COMMAND.Recalibrate]: 2,
  [COMMAND.SenseInterruptStatus]: 1,
  [COMMAND.WriteDeletedData]: 9,
  [COMMAND.ReadId]: 2,
  [COMMAND.ReadDeletedData]: 9,
  [COMMAND.FormatTrack]: 6,
  [COMMAND.Seek]: 3,
};

const DRIVE_COUNT = 2;
const MAX_CYLINDER = 79;
/**
 * µPD765 datasheet, Recalibrate: the controller sends at most 77 step pulses;
 * if the drive has not signalled track 0 by then, the command ends with
 * Equipment Check (IC=01).
 */
const RECALIBRATE_MAX_STEPS = 77;
/** Drives spin at 300 rpm: one revolution every 200 ms. */
export const REVOLUTION_US = 200_000;
/** Data comes off the disk at 250 kbit/s (double density MFM): one byte every 32 µs. */
export const BYTE_US = 32;
/**
 * Sectors are evenly spread over the track (the image does not record the
 * gaps). From the start of a sector, the ID field passes in this time and
 * the first data byte comes after gap 2.
 */
const ID_FIELD_US = 10 * BYTE_US;
const DATA_OFFSET_US = 50 * BYTE_US;
const BAD_CYLINDER = 0xff;
/**
 * SPECIFY's first parameter holds the step rate time (SRT) in its high nibble.
 * The µPD765 datasheet gives SRT as (16 - n) ms at an 8 MHz clock; the CPC
 * clocks its FDC at 4 MHz, which doubles every time: (16 - n) * 2 ms.
 */
const SRT_SHIFT = 4;
const SRT_STEPS = 16;
const SRT_UNIT_US = 2_000;
/** AMSDOS sends SPECIFY &A1 (SRT 10): 12 ms a track, the rate used until a SPECIFY. */
const DEFAULT_STEP_US = (SRT_STEPS - 0xa) * SRT_UNIT_US;

/** A movement of a drive's head, reported to the page for the drive sounds. */
export interface HeadStep {
  readonly drive: number;
  /** Number of step pulses sent to the drive: one per track moved. */
  readonly tracks: number;
  /** Time between two step pulses, set by SPECIFY. */
  readonly stepUs: number;
}
/** Each sector of a Format Track command is described by four bytes: C, H, R, N. */
const FORMAT_ID_BYTES = 4;

const PHASE = { command: 0, executionRead: 1, executionWrite: 2, result: 3 } as const;
type Phase = (typeof PHASE)[keyof typeof PHASE];

class Drive {
  disk: DiskImage | undefined;
  cylinder = 0;
  /** Position of the disk under the head, in microseconds since the index hole. */
  angle = 0;

  track(side: number): Track | undefined {
    const disk = this.disk;
    if (!disk) return undefined;
    return disk.tracks.at(Math.min(side, disk.sides - 1))?.at(this.cylinder);
  }

  /** Replaces a track, growing the image when the CPC formats past its end. */
  setTrack(side: number, track: Track): void {
    const disk = this.disk;
    if (!disk) return;
    const tracks = disk.tracks[Math.min(side, disk.sides - 1)];
    for (let t = tracks.length; t < this.cylinder; t++) tracks[t] = { sectors: [] };
    tracks[this.cylinder] = track;
    if (this.cylinder >= disk.trackCount) {
      disk.trackCount = this.cylinder + 1;
      for (const other of disk.tracks)
        for (let t = other.length; t < disk.trackCount; t++) other[t] = { sectors: [] };
    }
  }
}

/** State of a running Format Track command. */
interface Format {
  readonly drive: Drive;
  readonly unitHead: number;
  readonly sectorCount: number;
  readonly filler: number;
  readonly ids: number[];
}

/** State of a running read or write command. */
interface Transfer {
  readonly drive: Drive;
  /** Changes during a multi-track read, when the transfer moves to side 1. */
  side: number;
  /** ID of the current sector: C, H, R, N. */
  readonly id: [number, number, number, number];
  readonly lastSector: number;
  readonly multiTrack: boolean;
  readonly skipDeleted: boolean;
  /** Whether the command reads/writes sectors with a deleted data mark. */
  readonly deleted: boolean;
  /** Read Track reads sectors in physical order, ignoring R. */
  readonly wholeTrack: boolean;
  sector: Sector | undefined;
  buffer: Uint8Array;
  position: number;
  st1: number;
  st2: number;
}

/**
 * NEC µPD765A floppy disk controller, as wired in the CPC 6128 (no DMA,
 * no interrupt, terminal count not connected).
 *
 * The disks turn: a sector can only be read or written when it passes
 * under the head, its bytes then come every 32 µs, Read ID returns the next
 * ID to pass, and a sector that is not there is given up at the second index
 * pulse. Copy protections measure these delays. Seeks are instantaneous (the
 * head steps are reported to onHeadStep) and the CPU is never too slow (no overrun).
 */
export class Fdc {
  private readonly drives = Array.from({ length: DRIVE_COUNT }, () => new Drive());
  private phase: Phase = PHASE.command;
  private command: number[] = [];
  private result: number[] = [];
  private transfer: Transfer | undefined;
  private format: Format | undefined;
  /**
   * Drives with a seek or recalibrate completion not yet reported, with the
   * extra ST0 bits of that completion. The chip keeps one such status per
   * drive: another seek on the same drive replaces it.
   */
  private readonly seekEnded = new Map<number, number>();
  /** Number of weak sector reads, to return a different version each time. */
  private weakReads = 0;
  /** Microseconds of rotation before the controller can go on (no request for master meanwhile). */
  private waitUs = 0;
  /** What to do when the wait is over, when it ends the command. */
  private afterWait: (() => void) | undefined;
  /** Time between two head steps, from the last SPECIFY. */
  private stepUs = DEFAULT_STEP_US;
  motorOn = false;
  /**
   * Called when a Seek or Recalibrate moves a head. The controller here moves
   * it at once; the listener can spread the steps over tracks * stepUs.
   */
  onHeadStep?: (step: HeadStep) => void;
  /** Called after the CPC changed the contents of the disk in a drive. */
  onWrite?: (drive: number) => void;

  /** Inserts a disk into drive 0 (A) or 1 (B); undefined ejects it. */
  insert(disk: DiskImage | undefined, drive = 0): void {
    const target = this.drives[drive];
    target.disk = disk;
    target.angle = 0;
  }

  disk(drive = 0): DiskImage | undefined {
    return this.drives[drive].disk;
  }

  /**
   * Turns the disks while the motor is on. With the motor off the disc stops,
   * no sector or index pulse comes, and a command waiting for one waits until
   * the motor turns again. The datasheet also ends a command whose drive
   * changes its Ready line (IC=11); whether the CPC's drives drop Ready when
   * their motor stops is not established, so that is not modelled.
   */
  advance(us: number): void {
    if (!this.motorOn) return;
    for (const drive of this.drives) drive.angle = (drive.angle + us) % REVOLUTION_US;
    if (this.waitUs <= 0) {
      // A byte waiting for the CPU: the disk keeps turning, and the next byte
      // comes BYTE_US after this one passed under the head, not after the
      // CPU took it (µPD765 datasheet: the data rate is the disk's). The
      // lateness is kept up to one byte: later than that, a real controller
      // would lose bytes (overrun), which is not emulated.
      if (this.transfer) this.waitUs = Math.max(this.waitUs - us, -BYTE_US);
      return;
    }
    this.waitUs = Math.max(this.waitUs - us, -BYTE_US);
    if (this.waitUs <= 0 && this.afterWait) {
      const then = this.afterWait;
      this.afterWait = undefined;
      then();
    }
  }

  /** Waits until the disk has turned by this many microseconds. */
  private wait(us: number, then?: () => void): void {
    this.waitUs = us;
    this.afterWait = then;
  }

  /** Rotation time until the given position comes under the head. */
  private untilAngle(drive: Drive, angle: number): number {
    return (((angle - drive.angle) % REVOLUTION_US) + REVOLUTION_US) % REVOLUTION_US;
  }

  hasDisk(drive = 0): boolean {
    return this.drives[drive].disk !== undefined;
  }

  reset(): void {
    this.phase = PHASE.command;
    this.command = [];
    this.result = [];
    this.transfer = undefined;
    this.format = undefined;
    this.seekEnded.clear();
    this.wait(0);
    this.motorOn = false;
    this.stepUs = DEFAULT_STEP_US;
    for (const drive of this.drives) drive.cylinder = 0;
  }

  readStatus(): number {
    switch (this.phase) {
      case PHASE.command:
        return MSR_REQUEST_FOR_MASTER | (this.command.length > 0 ? MSR_BUSY : 0);
      case PHASE.executionRead:
        return this.request() | MSR_DATA_TO_CPU | MSR_EXECUTION | MSR_BUSY;
      case PHASE.executionWrite:
        return this.request() | MSR_EXECUTION | MSR_BUSY;
      default:
        return MSR_REQUEST_FOR_MASTER | MSR_DATA_TO_CPU | MSR_BUSY;
    }
  }

  /** Request for master: a data byte can be exchanged now. */
  private request(): number {
    return this.waitUs > 0 || (!this.transfer && !this.format) ? 0 : MSR_REQUEST_FOR_MASTER;
  }

  readData(): number {
    if (this.phase === PHASE.executionRead) return this.readNextByte();
    if (this.phase !== PHASE.result) return 0xff;
    const value = this.result.shift() ?? 0xff;
    if (this.result.length === 0) this.phase = PHASE.command;
    return value;
  }

  writeData(value: number): void {
    if (this.phase === PHASE.executionWrite) {
      if (this.format) this.formatNextByte(this.format, value);
      else this.writeNextByte(value);
      return;
    }
    if (this.phase !== PHASE.command) return;
    this.command.push(value);
    const length = COMMAND_LENGTH[this.command[0] & CMD_CODE_MASK] ?? 1;
    if (this.command.length >= length) {
      const command = this.command;
      this.command = [];
      this.execute(command);
    }
  }

  private execute(command: number[]): void {
    const code = command[0] & CMD_CODE_MASK;
    const driveNumber = (command[1] ?? 0) & 1;
    const drive = this.drives[driveNumber];
    switch (code) {
      case COMMAND.Specify:
        // Only the step rate is kept, for the drive sounds; head load and unload times are not modelled.
        this.stepUs = (SRT_STEPS - (command[1] >> SRT_SHIFT)) * SRT_UNIT_US;
        return;
      case COMMAND.SenseDriveStatus:
        this.finish([this.driveStatus(drive, command[1])]);
        return;
      case COMMAND.Recalibrate: {
        // Steps outwards until the drive signals track 0: none when the head
        // is already there, and at most 77 steps.
        const steps = Math.min(drive.cylinder, RECALIBRATE_MAX_STEPS);
        const cylinder = drive.cylinder - steps;
        this.moveHead(driveNumber, cylinder, cylinder > 0 ? ST0_ABNORMAL | ST0_EQUIPMENT_CHECK : 0);
        return;
      }
      case COMMAND.Seek:
        this.moveHead(driveNumber, Math.min(command[2], MAX_CYLINDER));
        return;
      case COMMAND.SenseInterruptStatus:
        this.senseInterrupt();
        return;
      case COMMAND.ReadId:
        this.readId(drive, command[1]);
        return;
      case COMMAND.ReadData:
      case COMMAND.ReadDeletedData:
      case COMMAND.ReadTrack:
      case COMMAND.WriteData:
      case COMMAND.WriteDeletedData:
        this.startTransfer(command, drive);
        return;
      case COMMAND.FormatTrack:
        this.startFormat(command, drive);
        return;
      default:
        this.finish([ST0_INVALID]);
    }
  }

  /** Steps a head to a cylinder: one step pulse per track, none when it is already there. */
  private moveHead(driveNumber: number, cylinder: number, st0 = 0): void {
    const drive = this.drives[driveNumber];
    const tracks = Math.abs(cylinder - drive.cylinder);
    drive.cylinder = cylinder;
    this.seekEnded.set(driveNumber, st0);
    if (tracks > 0) this.onHeadStep?.({ drive: driveNumber, tracks, stepUs: this.stepUs });
  }

  private finish(result: number[]): void {
    this.wait(0);
    this.result = result;
    this.phase = PHASE.result;
    this.transfer = undefined;
    this.format = undefined;
  }

  private isReady(drive: Drive): boolean {
    return drive.disk !== undefined && this.motorOn;
  }

  private driveStatus(drive: Drive, unitHead: number): number {
    return (
      (unitHead & 0x07) |
      (this.isReady(drive) ? ST3_READY : 0) |
      (drive.disk?.writeProtected ? ST3_WRITE_PROTECTED : 0) |
      (drive.cylinder === 0 ? ST3_TRACK_0 : 0) |
      ((drive.disk?.sides ?? 1) > 1 ? ST3_TWO_SIDED : 0)
    );
  }

  private senseInterrupt(): void {
    const pending = this.seekEnded.entries().next();
    if (pending.done) {
      this.finish([ST0_INVALID]);
      return;
    }
    const [driveNumber, st0] = pending.value;
    this.seekEnded.delete(driveNumber);
    const drive = this.drives[driveNumber];
    const notReady = this.isReady(drive) ? 0 : ST0_ABNORMAL | ST0_NOT_READY;
    this.finish([ST0_SEEK_END | st0 | notReady | driveNumber, drive.cylinder]);
  }

  private statusResult(unitHead: number, st0: number, st1: number, st2: number, id: number[]): number[] {
    return [st0 | (unitHead & 0x07), st1, st2, ...id];
  }

  private readId(drive: Drive, unitHead: number): void {
    const sectors = this.isReady(drive) ? (drive.track(unitHead >> 2)?.sectors ?? []) : [];
    if (sectors.length === 0) {
      const st0 = ST0_ABNORMAL | (this.isReady(drive) ? 0 : ST0_NOT_READY);
      this.finish(this.statusResult(unitHead, st0, ST1_MISSING_ADDRESS_MARK, 0, [0, 0, 0, 0]));
      return;
    }
    // The result comes once the next ID field has passed under the head.
    const slot = REVOLUTION_US / sectors.length;
    const index = Math.ceil(drive.angle / slot) % sectors.length;
    const sector = sectors[index];
    this.phase = PHASE.executionRead;
    this.wait(this.untilAngle(drive, index * slot) + ID_FIELD_US, () => {
      this.finish(this.statusResult(unitHead, 0, 0, 0, [sector.c, sector.h, sector.r, sector.n]));
    });
  }

  private startTransfer(command: number[], drive: Drive): void {
    const code = command[0] & CMD_CODE_MASK;
    const unitHead = command[1];
    const id: [number, number, number, number] = [command[2], command[3], command[4], command[5]];
    if (!this.isReady(drive)) {
      this.finish(this.statusResult(unitHead, ST0_ABNORMAL | ST0_NOT_READY, 0, 0, id));
      return;
    }
    const write = code === COMMAND.WriteData || code === COMMAND.WriteDeletedData;
    if (write && drive.disk?.writeProtected) {
      this.finish(this.statusResult(unitHead, ST0_ABNORMAL, ST1_NOT_WRITABLE, 0, id));
      return;
    }
    this.transfer = {
      drive,
      side: (unitHead >> 2) & 1,
      id,
      lastSector: command[6],
      multiTrack: (command[0] & CMD_MULTI_TRACK) !== 0,
      skipDeleted: (command[0] & CMD_SKIP_DELETED) !== 0,
      deleted: code === COMMAND.ReadDeletedData || code === COMMAND.WriteDeletedData,
      wholeTrack: code === COMMAND.ReadTrack,
      sector: undefined,
      buffer: new Uint8Array(0),
      position: 0,
      st1: 0,
      st2: 0,
    };
    this.phase = write ? PHASE.executionWrite : PHASE.executionRead;
    this.loadSector(this.transfer, true);
  }

  /**
   * Finds the sector named by the transfer's ID (C, H, R and N must all
   * match) and prepares its data, available when it comes under the head.
   */
  private loadSector(transfer: Transfer, first: boolean): void {
    const drive = transfer.drive;
    const sectors = drive.track(transfer.side)?.sectors ?? [];
    const [c, h, r, n] = transfer.id;
    const index = transfer.wholeTrack
      ? first
        ? 0
        : (transfer.sector ? sectors.indexOf(transfer.sector) : -1) + 1
      : sectors.findIndex((s) => s.c === c && s.h === h && s.r === r && s.n === n);
    const sector = index >= 0 ? sectors[index] : undefined;

    if (!sector) {
      // Searched for a whole turn: the controller gives up at the second index pulse.
      const st1 = sectors.length === 0 ? ST1_MISSING_ADDRESS_MARK : ST1_NO_DATA;
      const other = transfer.wholeTrack ? undefined : sectors.find((s) => s.r === r && s.c !== c);
      const st2 = other ? ST2_WRONG_CYLINDER | (other.c === BAD_CYLINDER ? ST2_BAD_CYLINDER : 0) : 0;
      transfer.sector = undefined;
      transfer.buffer = new Uint8Array(0);
      this.wait(this.untilAngle(drive, 0) + REVOLUTION_US, () => {
        this.end(transfer, ST0_ABNORMAL, transfer.st1 | st1, transfer.st2 | st2);
      });
      return;
    }

    const reading = this.phase === PHASE.executionRead;
    const isDeleted = (sector.st2 & ST2_CONTROL_MARK) !== 0;
    // Only reads look at the data mark: Write Data and Write Deleted Data
    // write their own mark over whatever was there.
    const markMismatch = reading && isDeleted !== transfer.deleted;
    if (markMismatch && transfer.skipDeleted && !transfer.wholeTrack) {
      // SK set: skip the sector and move on as if it had been read.
      transfer.st2 |= ST2_CONTROL_MARK;
      this.nextSector(transfer);
      return;
    }

    transfer.sector = sector;
    this.addSectorStatus(transfer, sector, reading, markMismatch);
    const size = transfer.wholeTrack ? sectorSize(transfer.id[3]) : sector.data.length;
    transfer.buffer =
      this.phase === PHASE.executionRead ? this.sectorData(sector).subarray(0, size) : new Uint8Array(size);
    transfer.position = 0;
    const slot = REVOLUTION_US / sectors.length;
    this.wait(this.untilAngle(drive, index * slot) + DATA_OFFSET_US);
  }

  /** Adds the errors recorded on a sector to the command's status. */
  private addSectorStatus(transfer: Transfer, sector: Sector, reading: boolean, markMismatch: boolean): void {
    if (reading) {
      transfer.st1 |= sector.st1 & ~ST1_END_OF_CYLINDER;
      transfer.st2 |= (sector.st2 & ~ST2_CONTROL_MARK) | (markMismatch ? ST2_CONTROL_MARK : 0);
    } else if ((sector.st1 & ST1_DATA_ERROR) !== 0 && (sector.st2 & ST2_DATA_ERROR_IN_DATA_FIELD) === 0) {
      // A write reads the ID field only: a CRC error there stops it, one in
      // the old data does not matter, the data is replaced.
      transfer.st1 |= ST1_DATA_ERROR;
    }
  }

  /** The data read from a sector: weak sectors return one of their versions in turn. */
  private sectorData(sector: Sector): Uint8Array {
    const copies = sector.copies;
    if (!copies) return sector.data;
    return copies[this.weakReads++ % copies.length];
  }

  private readNextByte(): number {
    const transfer = this.transfer;
    if (!transfer || this.waitUs > 0) return 0xff;
    this.waitUs += BYTE_US;
    const value = transfer.buffer[transfer.position++] ?? 0xff;
    if (transfer.position >= transfer.buffer.length) this.sectorDone(transfer);
    return value;
  }

  private writeNextByte(value: number): void {
    const transfer = this.transfer;
    if (!transfer || this.waitUs > 0) return;
    this.waitUs += BYTE_US;
    transfer.buffer[transfer.position++] = value;
    if (transfer.position < transfer.buffer.length) return;
    if (transfer.sector) {
      transfer.sector.data = transfer.buffer;
      transfer.sector.copies = undefined;
      // New data with a good CRC, behind a normal or a deleted data mark.
      transfer.sector.st1 = 0;
      transfer.sector.st2 = transfer.deleted ? ST2_CONTROL_MARK : 0;
      this.onWrite?.(this.drives.indexOf(transfer.drive));
    }
    this.sectorDone(transfer);
  }

  /** Format Track: N, sectors per track, gap length (ignored) and filler byte. */
  private startFormat(command: number[], drive: Drive): void {
    const unitHead = command[1];
    if (!this.isReady(drive)) {
      this.finish(this.statusResult(unitHead, ST0_ABNORMAL | ST0_NOT_READY, 0, 0, [0, 0, 0, command[2]]));
      return;
    }
    if (drive.disk?.writeProtected) {
      this.finish(this.statusResult(unitHead, ST0_ABNORMAL, ST1_NOT_WRITABLE, 0, [0, 0, 0, command[2]]));
      return;
    }
    this.format = { drive, unitHead, sectorCount: command[3], filler: command[5], ids: [] };
    this.phase = PHASE.executionWrite;
    if (command[3] === 0) this.endFormat(this.format);
  }

  private formatNextByte(format: Format, value: number): void {
    format.ids.push(value);
    if (format.ids.length >= format.sectorCount * FORMAT_ID_BYTES) this.endFormat(format);
  }

  private endFormat(format: Format): void {
    const ids: number[][] = [];
    for (let i = 0; i < format.ids.length; i += FORMAT_ID_BYTES)
      ids.push(format.ids.slice(i, i + FORMAT_ID_BYTES));
    format.drive.setTrack((format.unitHead >> 2) & 1, formattedTrack(ids, format.filler));
    this.onWrite?.(this.drives.indexOf(format.drive));
    this.finish(this.statusResult(format.unitHead, 0, 0, 0, ids.at(-1) ?? [0, 0, 0, 0]));
  }

  private sectorDone(transfer: Transfer): void {
    // A sector with a CRC error, or a mark mismatch, ends the command. Read
    // Track reads on to the end of the track whatever the CRC errors, and
    // reports them at the end (µPD765 datasheet, Read Diagnostic).
    const stopped = transfer.wholeTrack ? 0 : (transfer.st1 | transfer.st2) & ~ST2_CONTROL_MARK;
    const markMismatch = (transfer.st2 & ST2_CONTROL_MARK) !== 0 && !transfer.skipDeleted;
    if (stopped || markMismatch) {
      this.end(transfer, stopped ? ST0_ABNORMAL : 0, transfer.st1, transfer.st2);
      return;
    }
    this.nextSector(transfer);
  }

  private nextSector(transfer: Transfer): void {
    const lastOfTrack = transfer.wholeTrack
      ? transfer.drive.track(transfer.side)?.sectors.at(-1) === transfer.sector
      : false;
    if (transfer.id[2] === transfer.lastSector || lastOfTrack) {
      if (transfer.multiTrack && transfer.side === 0 && transfer.id[1] === 0) {
        // Multi-track: continue on side 1 from sector 1.
        transfer.id[1] = 1;
        transfer.id[2] = 1;
        transfer.side = 1;
        this.loadSector(transfer, true);
        return;
      }
      // The CPC never asserts Terminal Count: every multi-sector command ends
      // with "end of cylinder", which AMSDOS treats as success.
      transfer.id[2] = (transfer.id[2] + 1) & 0xff;
      this.end(transfer, ST0_ABNORMAL, transfer.st1 | ST1_END_OF_CYLINDER, transfer.st2);
      return;
    }
    transfer.id[2] = (transfer.id[2] + 1) & 0xff;
    this.loadSector(transfer, false);
  }

  private end(transfer: Transfer, st0: number, st1: number, st2: number): void {
    const unitHead = (transfer.side << 2) | this.drives.indexOf(transfer.drive);
    this.finish(this.statusResult(unitHead, st0, st1, st2, transfer.id));
  }
}
