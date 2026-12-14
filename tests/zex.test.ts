import { describe, expect, it } from 'vitest';
import { runZex, ZEXDOC_TESTS, zexFailure } from '../scripts/zex';

/** ZEXDOC's output: its banner, `tests` lines ending on OK (each OK is followed by CR, as its okmsg), then the end. */
function output(tests: number, end = 'Tests complete'): string {
  const lines = Array.from({ length: tests }, (_, i) => `test ${i}.......  OK\n\r`).join('');
  return `Z80doc instruction exerciser\n\r${lines}${end}`;
}

describe('the verdict of the Z80 exerciser', () => {
  it('passes a run that says OK to every test, then "Tests complete"', () => {
    expect(zexFailure(output(ZEXDOC_TESTS))).toBeUndefined();
  });

  it('fails a run with an ERROR, even on its last line, still unfinished', () => {
    expect(zexFailure(output(ZEXDOC_TESTS).replace('OK', 'ERROR **** crc expected:12345678'))).toBe(
      '1 test failed',
    );
    expect(zexFailure(`${output(5, '')}ld <bc,de>....  ERROR **** crc`)).toBe('1 test failed');
  });

  it('fails a run that stops early, or never says "Tests complete"', () => {
    expect(zexFailure(output(ZEXDOC_TESTS - 1))).toBe(
      `${ZEXDOC_TESTS - 1} tests passed, ${ZEXDOC_TESTS} expected`,
    );
    expect(zexFailure(output(ZEXDOC_TESTS, ''))).toBe('The exerciser did not say "Tests complete"');
    expect(zexFailure('')).toBe(`0 tests passed, ${ZEXDOC_TESTS} expected`);
  });
});

describe('the CP/M stub of the Z80 exerciser', () => {
  // At 0100h: LD C,9 / LD DE,0112h / CALL 5 / LD C,2 / LD E,'!' / CALL 5 / JP 0, then "Hi\n$" at 0112h.
  const program = new Uint8Array([
    0x0e, 0x09, 0x11, 0x12, 0x01, 0xcd, 0x05, 0x00, 0x0e, 0x02, 0x1e, 0x21, 0xcd, 0x05, 0x00, 0xc3, 0x00,
    0x00, 0x48, 0x69, 0x0a, 0x24,
  ]);

  it('prints what the program prints through the BDOS, line by line, until it ends', () => {
    const lines: string[] = [];
    const run = runZex(program, 1e6, (line) => lines.push(line));
    expect(run.ended).toBe(true);
    expect(run.output).toBe('Hi\n!');
    expect(lines).toEqual(['Hi', '!']);
    expect(run.tStates).toBeGreaterThan(0);
  });

  it('gives up on a program that never ends, after the T-state limit', () => {
    const loop = new Uint8Array([0x18, 0xfe]); // JR $
    const run = runZex(loop, 1000);
    expect(run.ended).toBe(false);
    expect(run.tStates).toBeGreaterThanOrEqual(1000);
    expect(run.tStates).toBeLessThan(1100);
  });
});
