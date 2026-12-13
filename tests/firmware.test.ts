import { beforeEach, describe, expect, it } from 'vitest';
import { cpc6128, CPU_CLOCK, SCREEN_HEIGHT, SCREEN_WIDTH, type Cpc } from '../src/cpc/cpc';
import { nodeCpc6128 } from '../scripts/roms';
import { listFiles, parseDsk } from '../src/disk/dsk';
import { createBlankDisk } from '../src/disk/dsk-writer';
import { basicSource, FILE_TYPE, fileContents, readFile, writeFile } from '../src/disk/amsdos';
import { basicFiles, fileName, openBasicFile, saveBasicFile } from '../src/ui/basic-files';
import { KeyboardInput } from '../src/input';
import { DiscSet, orderDiscs } from '../src/ui/disc-set';
import type { HeadStep } from '../src/disk/fdc';
import { parseTzx } from '../src/tape/tzx';
import { loadSnapshot, saveSnapshot } from '../src/cpc/snapshot';
import { buildCdt, TAPE_FILE_TYPE } from './helpers/cpc-tape';
import { blankDataDisk } from './helpers/dsk-builder';
import { readScreenText } from './helpers/screen-text';
import { BOOT_TIME, testRoms } from './helpers/machines';
import { readyCpc, readySnapshot } from './helpers/snapshots';

/**
 * End-to-end tests running the real Amstrad firmware. They need the ROM
 * committed in public/roms. The firmware boots once for the run: each test
 * starts from a snapshot of its Ready prompt.
 */
/** How often a test that waits for the screen looks at it, in seconds of the CPC's time. */
const CHECK_SECONDS = 0.1;

describe('CPC 6128 with the Amstrad firmware', () => {
  const roms = testRoms();
  let cpc: Cpc;
  let input: KeyboardInput;

  const screen = (): string[] => readScreenText(cpc, roms.system.subarray(0, 0x4000));
  /** Types text through the same path as the browser's paste, then lets BASIC run. */
  const type = (text: string, seconds = 0.5): void => {
    input.typeText(text);
    while (input.pending > 0) cpc.run(CPU_CLOCK / 50);
    cpc.run(seconds * CPU_CLOCK);
  };
  /**
   * Types text, then lets BASIC run until what the test expects is done (on
   * the screen, on the disc), for at most this long: the assertions that
   * follow check it.
   */
  const typeUntil = (text: string, done: () => boolean, seconds: number): void => {
    type(text, 0);
    for (let t = 0; t < seconds && !done(); t += CHECK_SECONDS) cpc.run(CHECK_SECONDS * CPU_CLOCK);
  };
  const showing = (text: string) => (): boolean => screen().join('\n').includes(text);
  const showingLine = (line: string) => (): boolean => screen().includes(line);

  beforeEach(() => {
    ({ cpc, input } = readyCpc());
  });

  it('boots to the BASIC 1.1 prompt', () => {
    const text = screen().join('\n');
    expect(text).toContain('Amstrad 128K Microcomputer');
    expect(text).toContain('BASIC 1.1');
    expect(screen()).toContain('Ready');
  });

  it('displays the boot screen in mode 1 with the default colours', () => {
    ({ cpc, input } = readyCpc(readySnapshot(), { picture: true }));
    expect(cpc.gateArray.mode).toBe(1);
    expect(cpc.gateArray.inks[0]).toBe(0x04); // blue paper
    expect(cpc.gateArray.inks[1]).toBe(0x0a); // bright yellow pen
    const pixels = new Set(cpc.video.frameBuffer);
    expect(pixels.has(0xff800000)).toBe(true); // blue
    expect(pixels.has(0xff00ffff)).toBe(true); // yellow
  });

  it('shows whole frames: a screen change appears at the next VSYNC, not half drawn', () => {
    ({ cpc, input } = readyCpc(readySnapshot(), { picture: true }));
    const SLICE = 64; // T-states: a few instructions at a time
    const toNextFrame = (): void => {
      const frame = cpc.frameCount;
      while (cpc.frameCount === frame) cpc.run(SLICE);
    };
    toNextFrame();
    const before = cpc.video.frameBuffer.slice();
    // The whole screen to pen 3 (mode 1), just after the VSYNC.
    cpc.memory.ram.fill(0xff, 0xc000, 0x10000);
    const frame = cpc.frameCount;
    cpc.run(CPU_CLOCK / 100); // half a frame: the beam is mid screen
    expect(cpc.frameCount).toBe(frame);
    expect(cpc.video.frameBuffer).toEqual(before);
    toNextFrame();
    const after = cpc.video.frameBuffer;
    expect(after).not.toEqual(before);
    // Every line of the paper area changed, the top as well as the bottom.
    const pen3 = after[(SCREEN_HEIGHT / 2) * SCREEN_WIDTH + SCREEN_WIDTH / 2];
    expect(pen3).not.toBe(before[(SCREEN_HEIGHT / 2) * SCREEN_WIDTH + SCREEN_WIDTH / 2]);
    expect(after[60 * SCREEN_WIDTH + SCREEN_WIDTH / 2]).toBe(pen3);
    expect(after[230 * SCREEN_WIDTH + SCREEN_WIDTH / 2]).toBe(pen3);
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
    typeUntil('CAT\n', showing('178K free'), 4);
    const text = screen().join('\n');
    expect(text).toContain('Drive A: user  0');
    expect(text).toContain('178K free');
  });

  it('saves a program to disc and loads it back', () => {
    cpc.insertDisk(parseDsk(blankDataDisk()));
    type('10 PRINT "FROM DISC"\nSAVE"HELLO\nNEW\n', 4);
    type('CAT\n', 4);
    expect(screen().join('\n')).toContain('HELLO   .BAS');
    typeUntil('RUN"HELLO\n', showingLine('FROM DISC'), 4);
    expect(screen()).toContain('FROM DISC');
  });

  it('lists a program saved in tokens as LIST shows it', () => {
    const disk = createBlankDisk();
    cpc.insertDisk(disk);
    // Typed in lower case: LIST puts keywords in capitals. Lines fit the 40 columns of the screen.
    const typed = [
      '10 for i%=1 to 2:print i%;:next',
      '20 a$="x:y"+chr$(65):b!=1.5e-5',
      "30 if a>=b then 10 else c=&ff ' ok",
      '40 rem as : typed',
      '50 data 1,ab:print a;fn s(&x11)',
      '60 def fns(x)=x^2 mod 2:|disc',
    ];
    const listed = [
      '10 FOR i%=1 TO 2:PRINT i%;:NEXT',
      '20 a$="x:y"+CHR$(65):b!=0.000015',
      "30 IF a>=b THEN 10 ELSE c=&FF ' ok",
      '40 REM as : typed',
      '50 DATA 1,ab:PRINT a;FN s(&X11)',
      '60 DEF FNs(x)=x^2 MOD 2:|DISC',
    ];
    // AMSDOS gives the file its name when it closes it, once written
    typeUntil(`${typed.join('\n')}\nSAVE"P\n`, () => readFile(disk, 'P.BAS') !== undefined, 4);
    const file = readFile(disk, 'P.BAS');
    expect(file && fileContents(file).header?.type).toBe(FILE_TYPE.basic);
    expect(openBasicFile(disk, 'p')).toBe(`${listed.join('\n')}\n`);
    typeUntil('CLS:LIST\n', showingLine(listed[listed.length - 1]), 1);
    expect(screen().filter((line) => /^\d+ /.test(line))).toEqual(listed);
  });

  it('runs a listing the editor saved over a tokenised program', () => {
    const disk = createBlankDisk();
    cpc.insertDisk(disk);
    // SAVE"NAME",A writes an ASCII file without extension: the editor lists and opens it too.
    type('10 PRINT "OLD"\nSAVE"PROG\n', 4);
    type('SAVE"TEXT",A\n', 4);
    type('NEW\n');
    expect(basicFiles(disk)).toEqual(['PROG.BAS', 'TEXT']);
    expect(openBasicFile(disk, fileName('TEXT'))).toBe('10 PRINT "OLD"\n');
    const listing = openBasicFile(disk, 'PROG.BAS').replace('OLD', 'NEW VERSION');
    saveBasicFile(disk, 'prog', listing);
    expect(fileContents(readFile(disk, 'PROG.BAS') ?? new Uint8Array()).header).toBeUndefined();
    typeUntil('RUN"PROG\n', showingLine('NEW VERSION'), 4);
    expect(screen()).toContain('NEW VERSION');
  });

  it('reports a missing disc', () => {
    typeUntil('CAT\n', showing('Drive A: disc missing'), 3);
    expect(screen().join('\n')).toContain('Drive A: disc missing');
  });

  it('uses drive B with |B, on a disc created by the emulator', () => {
    cpc.insertDisk(createBlankDisk(), 1);
    type('|B\n10 PRINT "ON B"\nSAVE"B\n', 4);
    typeUntil('CAT\n', showing('Drive B: user  0'), 4);
    expect(screen().join('\n')).toContain('Drive B: user  0');
    expect(listFiles(cpc.fdc.disk(1) ?? createBlankDisk())).toEqual(['B.BAS']);
  });

  it('runs BASIC and binary files written to a disc by the emulator', () => {
    const disk = createBlankDisk();
    writeFile(disk, 'MENU.BAS', basicSource('PRINT "BUILT BY INK"\nPRINT PEEK(&4000)'));
    writeFile(disk, 'DATA.BIN', Uint8Array.of(0x99), { type: FILE_TYPE.binary, load: 0x4000 });
    cpc.insertDisk(disk);
    typeUntil('MEMORY &3FFF\nLOAD"DATA.BIN"\nRUN"MENU\n', showingLine(' 153'), 4);
    const text = screen();
    expect(text).toContain('BUILT BY INK');
    expect(text).toContain(' 153');
  });

  it('loads a game from its second disc when the player swaps discs as it asks', () => {
    // A game on two discs: the loader on disc 1 waits for disc 2, then runs its next part.
    const disc1 = createBlankDisk();
    writeFile(disc1, 'LOADER.BAS', basicSource('PRINT "INSERT DISC 2"\nWHILE INKEY$="":WEND\nRUN"PART2"'));
    const disc2 = createBlankDisk();
    writeFile(disc2, 'PART2.BAS', basicSource('PRINT "PART TWO LOADED"'));
    const set = new DiscSet();
    set.replace(
      orderDiscs([
        { name: 'Game (Disk 2).dsk', disk: disc2, modified: false },
        { name: 'Game (Disk 1).dsk', disk: disc1, modified: false },
      ]),
    );
    cpc.insertDisk(set.current?.disk);
    typeUntil('RUN"LOADER\n', showingLine('INSERT DISC 2'), 4);
    expect(screen()).toContain('INSERT DISC 2');
    // AMSDOS reads the directory again for each file: the disc changed under it is seen at once.
    cpc.insertDisk(set.next()?.disk);
    typeUntil(' ', showingLine('PART TWO LOADED'), 4);
    expect(screen()).toContain('PART TWO LOADED');
  });

  it("runs the drive motor and steps the head at AMSDOS's rate while loading", () => {
    const disk = createBlankDisk();
    // 20K spans several tracks (9K a track on a data disc): the head has to step.
    writeFile(disk, 'BIG.BIN', new Uint8Array(20 * 1024), { type: FILE_TYPE.binary, load: 0x4000 });
    cpc.insertDisk(disk);
    const steps: HeadStep[] = [];
    cpc.fdc.onHeadStep = (step) => steps.push(step);
    let motorSeen = false;
    type('MEMORY &3FFF:LOAD"BIG.BIN"\n', 0);
    for (let frame = 0; frame < 12 * 50; frame++) {
      cpc.run(CPU_CLOCK / 50);
      motorSeen ||= cpc.fdc.motorOn;
    }
    expect(motorSeen).toBe(true);
    expect(steps.length).toBeGreaterThan(0);
    expect(steps.reduce((sum, step) => sum + step.tracks, 0)).toBeGreaterThanOrEqual(2);
    // AMSDOS's SPECIFY &A1: 12 ms a track with the CPC's 4 MHz FDC clock.
    expect(new Set(steps.map((step) => step.stepUs))).toEqual(new Set([12_000]));
    // AMSDOS turns the motor off a couple of seconds after the last access.
    cpc.run(5 * CPU_CLOCK);
    expect(cpc.fdc.motorOn).toBe(false);
  });

  it('saves a snapshot and resumes it in another machine', () => {
    type('a=42: MODE 2: INK 1,6: PRINT "SNAPSHOT"\n', 1);
    const snapshot = saveSnapshot(cpc);

    cpc = nodeCpc6128({}, roms);
    cpc.video.drawsPicture = false;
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
    const { system, amsdos } = testRoms();
    const cpc = cpc6128(system, amsdos, { crtcType });
    cpc.video.drawsPicture = false; // the test reads the screen memory, not the picture
    cpc.run(BOOT_TIME);
    expect(cpc.frameCount).toBeGreaterThanOrEqual(99);
    expect(readScreenText(cpc, system.subarray(0, 0x4000))).toContain('Ready');
  });
});
