import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Cpc, CPU_CLOCK } from '../src/cpc/cpc';
import { listFiles, parseDsk } from '../src/disk/dsk';
import { createBlankDisk } from '../src/disk/dsk-writer';
import { basicSource, FILE_TYPE, writeFile } from '../src/disk/amsdos';
import { KeyboardInput } from '../src/input';
import { parseTzx } from '../src/tape/tzx';
import { loadSnapshot, saveSnapshot } from '../src/cpc/snapshot';
import { buildCdt, TAPE_FILE_TYPE } from './helpers/cpc-tape';
import { blankDataDisk } from './helpers/dsk-builder';
import { readScreenText } from './helpers/screen-text';

/**
 * End-to-end tests running the real Amstrad firmware. They need the ROM
 * downloaded by `npm run roms` (done automatically by `npm test`).
 */
const ROM_PATH = 'public/roms/cpc6128.rom';
const AMSDOS_PATH = 'public/roms/amsdos.rom';
const BOOT_TIME = 2 * CPU_CLOCK;

describe('CPC 6128 with the Amstrad firmware', () => {
  let rom: Uint8Array;
  let amsdos: Uint8Array;
  let cpc: Cpc;
  let input: KeyboardInput;

  const screen = (): string[] => readScreenText(cpc, rom.subarray(0, 0x4000));
  /** Types text through the same path as the browser's paste, then lets BASIC run. */
  const type = (text: string, seconds = 0.5): void => {
    input.typeText(text);
    while (input.pending > 0) cpc.run(CPU_CLOCK / 50);
    cpc.run(seconds * CPU_CLOCK);
  };

  beforeAll(() => {
    if (!existsSync(ROM_PATH)) throw new Error(`${ROM_PATH} is missing: run "npm run roms" first`);
    rom = new Uint8Array(readFileSync(ROM_PATH));
    amsdos = new Uint8Array(readFileSync(AMSDOS_PATH));
  });

  beforeEach(() => {
    cpc = new Cpc({ system: rom, upper: { 7: amsdos } });
    input = new KeyboardInput(cpc.keyboard);
    cpc.onFrame = () => {
      input.tick();
    };
    cpc.run(BOOT_TIME);
  });

  it('boots to the BASIC 1.1 prompt', () => {
    const text = screen().join('\n');
    expect(text).toContain('Amstrad 128K Microcomputer');
    expect(text).toContain('BASIC 1.1');
    expect(screen()).toContain('Ready');
  });

  it('displays the boot screen in mode 1 with the default colours', () => {
    expect(cpc.gateArray.mode).toBe(1);
    expect(cpc.gateArray.inks[0]).toBe(0x04); // blue paper
    expect(cpc.gateArray.inks[1]).toBe(0x0a); // bright yellow pen
    const pixels = new Set(cpc.video.frameBuffer);
    expect(pixels.has(0xff800000)).toBe(true); // blue
    expect(pixels.has(0xff00ffff)).toBe(true); // yellow
  });

  it('evaluates a BASIC expression typed on the keyboard', () => {
    type('PRINT 6*7\n');
    expect(screen()).toContain('PRINT 6*7');
    expect(screen()).toContain(' 42');
  });

  it('types shifted characters and lower case', () => {
    type('print "Hello, World!"\n');
    expect(screen()).toContain('Hello, World!');
  });

  it('stores and runs a program', () => {
    type('10 FOR I=1 TO 3:PRINT I*I;:NEXT\nRUN\n', 1);
    expect(screen().join('\n')).toContain(' 1  4  9');
  });

  it('changes screen mode and inks', () => {
    type('MODE 2:INK 1,26:PRINT "OK"\n');
    expect(cpc.gateArray.mode).toBe(2);
    expect(cpc.gateArray.inks[1]).toBe(0x0b); // bright white
  });

  it('sees all 128K of RAM through the banking', () => {
    // Write a marker into the second 64K (bank 4), switch back, then read it again.
    type('OUT &7F00,&C4:POKE &4000,123:OUT &7F00,&C0:POKE &4000,45\n');
    expect(cpc.memory.ram[4 * 0x4000]).toBe(123);
    expect(cpc.memory.ram[1 * 0x4000]).toBe(45);
  });

  it('reads the keyboard and the frame flyback from BASIC', () => {
    type('FRAME:PRINT TIME>0\n');
    expect(screen()).toContain('-1');
  });

  it('comes back to the prompt after a reset', () => {
    type('PRINT 1\n');
    cpc.reset();
    cpc.run(BOOT_TIME);
    expect(screen()).toContain('Ready');
    expect(screen()).not.toContain('PRINT 1');
  });

  it('catalogues an empty disc through AMSDOS', () => {
    cpc.insertDisk(parseDsk(blankDataDisk()));
    type('CAT\n', 4);
    const text = screen().join('\n');
    expect(text).toContain('Drive A: user  0');
    expect(text).toContain('178K free');
  });

  it('saves a program to disc and loads it back', () => {
    cpc.insertDisk(parseDsk(blankDataDisk()));
    type('10 PRINT "FROM DISC"\nSAVE"HELLO\nNEW\n', 4);
    type('CAT\n', 4);
    expect(screen().join('\n')).toContain('HELLO   .BAS');
    type('RUN"HELLO\n', 4);
    expect(screen()).toContain('FROM DISC');
  });

  it('reports a missing disc', () => {
    type('CAT\n', 3);
    expect(screen().join('\n')).toContain('Drive A: disc missing');
  });

  it('uses drive B with |B, on a disc created by the emulator', () => {
    cpc.insertDisk(createBlankDisk(), 1);
    type('|B\n10 PRINT "ON B"\nSAVE"B\n', 4);
    type('CAT\n', 4);
    expect(screen().join('\n')).toContain('Drive B: user  0');
    expect(listFiles(cpc.fdc.disk(1) ?? createBlankDisk())).toEqual(['B.BAS']);
  });

  it('runs BASIC and binary files written to a disc by the emulator', () => {
    const disk = createBlankDisk();
    writeFile(disk, 'MENU.BAS', basicSource('PRINT "BUILT BY INK"\nPRINT PEEK(&4000)'));
    writeFile(disk, 'DATA.BIN', Uint8Array.of(0x99), { type: FILE_TYPE.binary, load: 0x4000 });
    cpc.insertDisk(disk);
    type('MEMORY &3FFF\nLOAD"DATA.BIN"\nRUN"MENU\n', 4);
    const text = screen();
    expect(text).toContain('BUILT BY INK');
    expect(text).toContain(' 153');
  });

  it('saves a snapshot and resumes it in another machine', () => {
    type('a=42: MODE 2: INK 1,6: PRINT "SNAPSHOT"\n', 1);
    const snapshot = saveSnapshot(cpc);

    cpc = new Cpc({ system: rom, upper: { 7: amsdos } });
    input = new KeyboardInput(cpc.keyboard);
    cpc.onFrame = () => {
      input.tick();
    };
    loadSnapshot(cpc, snapshot);
    cpc.run(CPU_CLOCK / 2);
    expect(cpc.gateArray.mode).toBe(2);
    expect(cpc.gateArray.inks[1]).toBe(0x0c); // INK 1,6: bright red
    type('MODE 1: PRINT a*2\n', 1);
    expect(screen()).toContain(' 84');
  });

  it('loads a file from a cassette, with the motor driven by the firmware', () => {
    cpc.tape.insert(
      parseTzx(
        buildCdt({
          name: 'DATA',
          type: TAPE_FILE_TYPE.binary,
          data: Uint8Array.of(0x5a, 0xa5),
          load: 0x4000,
        }),
      ),
    );
    type('MEMORY &3FFF\n|TAPE\nLOAD"",&4000\n', 1);
    expect(screen().join('\n')).toContain('Press PLAY then any key');
    expect(cpc.tape.motorOn).toBe(false);
    cpc.tape.playing = true;
    type(' ', 12); // 3 s of blank tape, then two records of ~2.7 s
    expect(screen().join('\n')).toContain('Loading DATA block 1');
    type('PRINT PEEK(&4000);PEEK(&4001)\n');
    expect(screen()).toContain(' 90  165');
    expect(cpc.tape.motorOn).toBe(false);
  });
});

describe('CPC 6128 firmware on every CRTC type', () => {
  it.each([1, 2, 3, 4] as const)('boots to the BASIC prompt with a type %i CRTC', (crtcType) => {
    const rom = new Uint8Array(readFileSync(ROM_PATH));
    const amsdos = new Uint8Array(readFileSync(AMSDOS_PATH));
    const cpc = new Cpc({ system: rom, upper: { 7: amsdos } }, { crtcType });
    cpc.run(BOOT_TIME);
    expect(cpc.frameCount).toBeGreaterThanOrEqual(99);
    expect(readScreenText(cpc, rom.subarray(0, 0x4000))).toContain('Ready');
  });
});
