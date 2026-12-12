/**
 * Runs a BASIC listing on a CPC 6128 in Node, as the editor's Start does:
 * the listing goes on a new disc as an ASCII file and BASIC is told
 * RUN"NAME. Keys can be fed on the way, and everything the firmware prints
 * is kept, so that a BASIC error shows up whatever the screen mode or colours.
 *
 * Usage: npx tsx scripts/run-basic.ts [--out dir] [--seconds 10] basic/snake.bas...
 * writes a screenshot of each second of each program to dir (basic/build/shots).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import { CPU_CLOCK, SCREEN_HEIGHT, SCREEN_WIDTH, type Cpc } from '../src/cpc/cpc';
import { CpcKey } from '../src/cpc/keyboard';
import { loadSnapshot, saveSnapshot } from '../src/cpc/snapshot';
import { basicSource, writeFile } from '../src/disk/amsdos';
import { createBlankDisk } from '../src/disk/dsk-writer';
import { KeyboardInput } from '../src/input';
import { exampleDiscName } from '../src/ui/basic-examples';
import { png } from '../disks/lib/png';
import { nodeCpc6128 } from './roms';

/**
 * TXT OUTPUT, the firmware's jumpblock entry that prints the character in A
 * on the screen (CPC 6128 Firmware Guide, section 15). BASIC prints
 * everything through it, its error messages too.
 */
export const TXT_OUTPUT = 0xbb5a;
/** Where the Z80 goes for an interrupt in mode 1, the CPC's. */
const IM1_VECTOR = 0x38;
/** T-states in a CRTC character (1 us): stepInstruction() counts in those. */
const T_STATES_PER_US = 4;
/** Time for the firmware to reach the Ready prompt after power-on. */
const BOOT_SECONDS = 2;

/**
 * The error messages of Locomotive BASIC 1.1 (CPC 6128 User Instructions,
 * chapter 8, error messages 1 to 32), and AMSDOS's message for a missing file.
 */
export const BASIC_ERRORS = [
  'Unexpected NEXT',
  'Syntax error',
  'Unexpected RETURN',
  'DATA exhausted',
  'Improper argument',
  'Overflow',
  'Memory full',
  'Line does not exist',
  'Subscript out of range',
  'Array already dimensioned',
  'Division by zero',
  'Invalid direct command',
  'Type mismatch',
  'String space full',
  'String too long',
  'String expression too complex',
  'Cannot CONTinue',
  'Unknown user function',
  'RESUME missing',
  'Unexpected RESUME',
  'Direct command found',
  'Operand missing',
  'Line too long',
  'EOF met',
  'File type error',
  'NEXT missing',
  'File already open',
  'Unknown command',
  'WEND missing',
  'Unexpected WEND',
  'File not open',
  'Broken in',
  'not found',
] as const;

/**
 * BASIC's prompt, printed when a program stops: what follows was typed in
 * direct mode. It ends a line, but may follow the program's last text when
 * the program moved the cursor with LOCATE (which prints nothing).
 */
const READY = 'Ready\r\n';

/** What a program printed: the firmware's output up to the Ready prompt that ends it. */
export function programOutput(printed: string): string {
  const end = printed.indexOf(READY);
  return end < 0 ? printed : printed.slice(0, end + READY.length);
}

/** The BASIC errors in what the firmware printed, one line each ("Syntax error in 30"). */
export function basicErrors(printed: string): string[] {
  return printed
    .split(/[\r\n]+/)
    .map((line) => line.trim())
    .filter((line) => BASIC_ERRORS.some((error) => line.includes(error)));
}

/** A step of the keys fed to a program: type text, hold keys down, or just wait. */
export type KeyStep = { type: string } | { hold: readonly CpcKey[]; seconds: number } | { wait: number };

export interface BasicRun {
  cpc: Cpc;
  /** What the program printed through TXT OUTPUT, from RUN to the Ready prompt if it stopped. */
  printed: string;
  /** The program stopped: BASIC printed Ready. */
  ended: boolean;
  /** The BASIC errors in what it printed. */
  errors: string[];
}

/** A CPC 6128 booted to the Ready prompt, as a snapshot: each run starts from it. */
export function bootedCpc(): Uint8Array {
  const cpc = nodeCpc6128();
  // the boot screen is not kept: a snapshot holds the memory, not the picture
  cpc.video.drawsPicture = false;
  cpc.run(BOOT_SECONDS * CPU_CLOCK);
  return saveSnapshot(cpc);
}

/** Runs the machine for this long, keeping what is printed. */
function runFor(cpc: Cpc, seconds: number, print: (char: number) => void): void {
  let remaining = seconds * CPU_CLOCK;
  while (remaining > 0) {
    const output = cpc.cpu.pc === TXT_OUTPUT;
    const char = cpc.cpu.a;
    remaining -= cpc.stepInstruction() * T_STATES_PER_US;
    // An interrupt taken there instead comes back to TXT OUTPUT: the character is kept then.
    if (output && cpc.cpu.pc !== IM1_VECTOR) print(char);
  }
}

export interface RunOptions {
  /** The file of the listing, which names it on the disc (see exampleDiscName). */
  file: string;
  /** Keys fed once RUN has been typed. */
  steps?: readonly KeyStep[];
  /** The machine to start from (bootedCpc()); a new one is booted otherwise. */
  snapshot?: Uint8Array;
  /** Called after each step with the machine. */
  afterStep?: (cpc: Cpc, step: number) => void;
  /** Whether the machine draws its frames, for screenshots (on unless false). */
  picture?: boolean;
}

/** Puts a listing on a disc in drive A, runs it, feeds it the keys, and reports what it printed. */
export function runBasic(listing: string, options: RunOptions): BasicRun {
  const cpc = nodeCpc6128();
  loadSnapshot(cpc, options.snapshot ?? bootedCpc());
  cpc.video.drawsPicture = options.picture ?? true;
  const name = exampleDiscName(options.file);
  const disk = createBlankDisk();
  writeFile(disk, name, basicSource(listing));
  cpc.insertDisk(disk);
  const input = new KeyboardInput(cpc.keyboard);
  cpc.onFrame = () => {
    input.tick();
  };
  let printed = '';
  const print = (char: number): void => {
    printed += String.fromCharCode(char);
  };
  input.typeText(`RUN"${name}\n`);
  while (input.pending > 0) runFor(cpc, 1 / 50, print);
  (options.steps ?? []).forEach((step, i) => {
    if ('type' in step) {
      input.typeText(step.type);
      while (input.pending > 0) runFor(cpc, 1 / 50, print);
    } else if ('hold' in step) {
      for (const key of step.hold) cpc.keyboard.press(key);
      runFor(cpc, step.seconds, print);
      for (const key of step.hold) cpc.keyboard.release(key);
    } else runFor(cpc, step.wait, print);
    options.afterStep?.(cpc, i);
  });
  const output = programOutput(printed);
  return { cpc, printed: output, ended: output.endsWith(READY), errors: basicErrors(output) };
}

/** The keys every example is fed: answers for INPUT and INKEY$, arrows, fire and digits. */
export const EXAMPLE_KEYS: readonly KeyStep[] = [
  // Loading an ASCII listing takes AMSDOS and BASIC a couple of seconds.
  { wait: 2.5 },
  { type: '7\n' },
  { wait: 0.5 },
  { hold: [CpcKey.CursorRight], seconds: 0.3 },
  { hold: [CpcKey.CursorUp], seconds: 0.3 },
  { type: '3' },
  { hold: [CpcKey.Space], seconds: 0.2 },
  { hold: [CpcKey.JoyLeft, CpcKey.JoyFire1], seconds: 0.3 },
  { type: '50\n' },
  { wait: 2 },
];

/** The CPC screen as a PNG, one pixel for two of the frame buffer across. */
export function screenshot(cpc: Cpc): Buffer {
  const buffer = cpc.video.frameBuffer;
  return png(SCREEN_WIDTH / 2, SCREEN_HEIGHT, (x, y) => {
    const abgr = buffer[y * SCREEN_WIDTH + x * 2];
    return [abgr & 0xff, (abgr >> 8) & 0xff, (abgr >> 16) & 0xff];
  });
}

function main(): void {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string', default: 'basic/build/shots' },
      seconds: { type: 'string', default: '10' },
    },
  });
  mkdirSync(values.out, { recursive: true });
  const snapshot = bootedCpc();
  const seconds = Number(values.seconds);
  for (const path of positionals) {
    const file = basename(path);
    const steps: KeyStep[] = [...EXAMPLE_KEYS];
    for (let s = 0; s < seconds; s++) steps.push({ wait: 1 });
    const { printed, ended, errors } = runBasic(readFileSync(path, 'utf8'), {
      file,
      steps,
      snapshot,
      afterStep: (cpc, i) => {
        if (i >= EXAMPLE_KEYS.length - 1) {
          writeFileSync(join(values.out, `${file.replace('.bas', '')}-${i}.png`), screenshot(cpc));
        }
      },
    });
    console.log(`${file}: ${errors.length > 0 ? errors.join(', ') : 'no error'}${ended ? ', ended' : ''}`);
    console.log(JSON.stringify(printed.slice(-300)));
  }
}

if (process.argv[1]?.endsWith('run-basic.ts')) main();
