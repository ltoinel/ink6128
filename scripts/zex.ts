/**
 * Runs the ZEXDOC/ZEXALL Z80 instruction exerciser under a minimal CP/M BDOS stub.
 * Usage: npx tsx scripts/zex.ts tests/fixtures/zexdoc.com
 *
 * The run passes only when the exerciser says "Tests complete" after an "OK"
 * for each of its tests and no ERROR: a run that stops early, or never ends,
 * fails with the reason.
 */
import { readFileSync } from 'node:fs';
import { Z80 } from '../src/z80/z80';

/** The tests in ZEXDOC's table (`tests:` in tests/fixtures/zexdoc.z80), each ending on "OK" or "ERROR". */
export const ZEXDOC_TESTS = 67;
/**
 * T-states after which a run is taken for a hang. A full ZEXDOC run takes
 * about 46 billion T-states (measured on this core): twice that is ample.
 */
export const ZEX_TSTATE_LIMIT = 100e9;

const CPM_TPA = 0x0100; // CP/M loads a .COM program at 0100h and jumps there
const CPM_WARM_BOOT = 0x0000; // JP 0 ends a CP/M program
const CPM_BDOS = 0x0005; // CALL 5 with the function in C
const BDOS_CONSOLE_OUTPUT = 2; // C=2: print the character in E
const BDOS_PRINT_STRING = 9; // C=9: print the string at DE, ended by '$'
const STRING_END = 0x24; // '$'
const HALT = 0x76;
const RET = 0xc9;
const STACK_TOP = 0xf000;

/** Why the exerciser's output is not a pass, or undefined when it is one. */
export function zexFailure(output: string, tests = ZEXDOC_TESTS): string | undefined {
  const lines = output.split('\n').map((line) => line.trim());
  const errors = lines.filter((line) => line.includes('ERROR')).length;
  if (errors > 0) return `${errors} test${errors > 1 ? 's' : ''} failed`;
  const passed = lines.filter((line) => line.endsWith('OK')).length;
  if (passed !== tests) return `${passed} tests passed, ${tests} expected`;
  if (!lines.some((line) => line.includes('Tests complete')))
    return 'The exerciser did not say "Tests complete"';
  return undefined;
}

export interface ZexRun {
  /** Everything the program printed. */
  output: string;
  /** T-states run. */
  tStates: number;
  /** Whether the program ended (warm boot) before the limit. */
  ended: boolean;
}

/** Runs a CP/M program to its end or to `limit` T-states; `print` gets each complete line as it comes. */
export function runZex(
  program: Uint8Array,
  limit = ZEX_TSTATE_LIMIT,
  print?: (line: string) => void,
): ZexRun {
  const mem = new Uint8Array(0x10000);
  mem.set(program, CPM_TPA);
  mem[CPM_WARM_BOOT] = HALT;
  mem[CPM_BDOS] = RET; // intercepted below
  const cpu = new Z80({
    read: (a) => mem[a],
    write: (a, v) => {
      mem[a] = v;
    },
    ioRead: () => 0xff,
    ioWrite: () => {},
  });
  cpu.pc = CPM_TPA;
  cpu.sp = STACK_TOP;
  let output = '';
  let printed = 0;
  let tStates = 0;
  while (!cpu.halted && tStates < limit) {
    if (cpu.pc === CPM_BDOS) {
      if (cpu.c === BDOS_CONSOLE_OUTPUT) output += String.fromCharCode(cpu.e);
      else if (cpu.c === BDOS_PRINT_STRING) {
        for (let a = cpu.de; mem[a] !== STRING_END; a = (a + 1) & 0xffff)
          output += String.fromCharCode(mem[a]);
      }
      const end = output.lastIndexOf('\n');
      if (print && end >= printed) {
        for (const line of output.slice(printed, end).split('\n')) print(line);
        printed = end + 1;
      }
    }
    tStates += cpu.step();
  }
  if (print && printed < output.length) print(output.slice(printed));
  return { output, tStates, ended: cpu.halted };
}

function main(): void {
  const program = readFileSync(process.argv[2] ?? 'tests/fixtures/zexdoc.com');
  const run = runZex(program, ZEX_TSTATE_LIMIT, (line) => process.stdout.write(line + '\n'));
  const failure = run.ended
    ? zexFailure(run.output)
    : `No end after ${ZEX_TSTATE_LIMIT.toExponential()} T-states: the exerciser hangs`;
  console.log(`${(run.tStates / 1e9).toFixed(2)} billion T-states`);
  if (failure !== undefined) {
    console.error(`✖ ZEXDOC: ${failure}`);
    process.exit(1);
  }
  console.log(`✓ ZEXDOC: ${ZEXDOC_TESTS} tests passed`);
}

if (process.argv[1]?.endsWith('zex.ts')) main();
