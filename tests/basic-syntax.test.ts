import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadDisks } from '../scripts/build-disks';
import { scaffoldDisk } from '../scripts/new-disk';
import { runBasic } from '../scripts/run-basic';
import { FUNCTION_NAMES, KEYWORD_NAMES } from '../src/basic/detokenize';
import { checkListing, SYNTAX_MESSAGES, type Diagnostic } from '../src/basic/syntax';
import { CPU_CLOCK, type Cpc } from '../src/cpc/cpc';
import { saveSnapshot } from '../src/cpc/snapshot';
import { parseDsk } from '../src/disk/dsk';
import { en } from '../src/i18n/en';
import type { KeyboardInput } from '../src/input';
import { basicFiles, openBasicFile } from '../src/ui/basic-files';
import {
  counts,
  describe as describeProblem,
  lineMarks,
  place,
  selection,
  summary,
} from '../src/ui/syntax-check';
import { ALL_LISTINGS, RUNNABLE } from './basic-syntax-corpus';
import { readyCpc, readySnapshot } from './helpers/snapshots';

/** The problems of a one-line program, as [message, column, length]. */
const problems = (listing: string): [string, number, number][] =>
  checkListing(listing).map((problem) => [problem.message, problem.column, problem.length]);
const messages = (listing: string): string[] => checkListing(listing).map((problem) => problem.message);

describe('BASIC syntax check: valid programs', () => {
  it.each(ALL_LISTINGS.map((listing, i) => [i, listing]))(
    'finds nothing wrong in listing %i',
    (_, listing) => {
      expect(checkListing(listing)).toEqual([]);
    },
  );

  it('covers every keyword and function of BASIC 1.1 in those listings', () => {
    const words = new Set(
      ALL_LISTINGS.join('\n')
        .toUpperCase()
        .match(/[A-Z][A-Z0-9]*\$?/g),
    );
    words.add('PRINT'); // also written ?
    const missing = [...KEYWORD_NAMES, ...FUNCTION_NAMES].filter((name) => !words.has(name));
    expect(missing).toEqual([]);
  });

  it('finds nothing wrong in the BASIC programs of the bundled discs', async () => {
    const programs: string[] = [];
    for (const [id, folder] of await loadDisks()) {
      const disk = parseDsk(folder.disk());
      for (const file of basicFiles(disk)) programs.push(`${id}/${file}`, openBasicFile(disk, file));
    }
    expect(programs.length).toBeGreaterThan(0);
    for (let i = 0; i < programs.length; i += 2) {
      expect({ file: programs[i], problems: checkListing(programs[i + 1]) }).toEqual({
        file: programs[i],
        problems: [],
      });
    }
  });

  it('finds nothing wrong in the programs npm run new-disk starts with', () => {
    const root = mkdtempSync(join(tmpdir(), 'ink6128-syntax-'));
    try {
      const files = [
        ...scaffoldDisk(root, 'hello', { title: 'Hello "CPC"' }),
        ...scaffoldDisk(root, 'hello-asm', { kind: 'asm' }),
      ].filter((file) => file.endsWith('.bas'));
      expect(files).toHaveLength(2);
      for (const file of files) expect(checkListing(readFileSync(file, 'latin1'))).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('accepts a listing without line numbers, as the editor numbers it', () => {
    expect(checkListing('MODE 1\nGOTO 30\nPRINT "thirty"\n\n')).toEqual([]);
  });
});

describe('BASIC syntax check: the examples of issue #65', () => {
  it('reports a misspelt command', () => {
    expect(checkListing('10 MODE 1\n20 PRIMT "HELLO"')).toEqual([
      {
        line: 1,
        number: 20,
        column: 3,
        length: 5,
        severity: 'error',
        message: 'syntax.unknownCommand',
        params: { name: 'PRIMT' },
      },
    ]);
  });

  it('reports a missing operand and a missing line number', () => {
    expect(problems('30 FOR I=1 TO')).toEqual([['syntax.operandMissing', 13, 1]]);
    expect(problems('40 GOTO')).toEqual([['syntax.lineNumberExpected', 7, 1]]);
  });
});

describe('BASIC syntax check: what the CPC refuses', () => {
  // Each line was typed and run on the emulated CPC 6128 with its real ROM (see the ROM test below).
  it.each([
    ['10 FORI=1TO3:PRINTI:NEXT', 'syntax.gluedKeyword'], // Syntax error: FORI is a variable
    ['10 PRINTA', 'syntax.gluedKeyword'],
    ['10 GOTO100', 'syntax.gluedKeyword'],
    ['10 REMhello', 'syntax.gluedKeyword'],
    ['10 TO=5', 'syntax.notACommand'],
    ['10 a=10:GOTO a', 'syntax.lineNumberExpected'], // GOTO takes digits only
    ['10 SOUND 1,200,,15', 'syntax.operandMissing'],
    ['10 PLOT 1,2,', 'syntax.operandMissing'],
    ['10 PRINT ((1+2)', 'syntax.missingBracket'],
    ['10 PRINT (1+2))', 'syntax.extraBracket'],
    ['10 PRINT 1+', 'syntax.operandMissing'],
    ['10 PRINT 1><2', 'syntax.unexpected'],
    ['10 PRINT LEN("a","b")', 'syntax.argsExact'],
    ['10 PRINT MAX()', 'syntax.argsAtLeast'],
    ['10 PRINT RIGHT$("abc")', 'syntax.argsExact'],
    ['10 MODE 1,2', 'syntax.argsExact'],
    ['10 CLS 1', 'syntax.argsNone'],
    ['10 END 5', 'syntax.argsNone'],
    ['10 PRINT POS(0)', 'syntax.expected'],
    ['10 a=5 b=3', 'syntax.unexpected'],
    ['10 DEF FNsq(x)=x*x', 'syntax.variableExpected'], // SQ is a function: FN SQ
    ['10 PRINT LEN(5)', 'syntax.stringExpected'], // Type mismatch
    ['10 PRINT ASC(65)', 'syntax.stringExpected'],
    ['10 PRINT "a"+1', 'syntax.stringExpected'],
    ['10 a$=5', 'syntax.stringExpected'],
    ['10 MODE "1"', 'syntax.numberExpected'],
    ['10 FOR a$=1 TO 2:NEXT', 'syntax.numberExpected'],
    ['10 GOTO 100', 'syntax.lineMissing'], // Line does not exist
    ['10 RESTORE 100', 'syntax.lineMissing'],
    ['10 RUN 100', 'syntax.lineMissing'],
    ['10 PEN', 'syntax.argsRange'], // Operand missing: an ink or a background mode
    ['10 PEN #1', 'syntax.argsRange'],
    ['10 PEN 1,', 'syntax.operandMissing'],
    ['10 PEN ,', 'syntax.operandMissing'],
    ['10 PEN 1,1,1', 'syntax.argsRange'],
    ['10 GRAPHICS PEN ,', 'syntax.operandMissing'],
    ['10 MOVE 1,2,,', 'syntax.operandMissing'], // the ink is left out only before an ink mode
    ['10 DRAW 1,2,1,', 'syntax.operandMissing'],
    ['10 MASK', 'syntax.argsRange'],
    ['10 MASK ,', 'syntax.operandMissing'],
    ['10 CURSOR 1,', 'syntax.operandMissing'],
    ['10 GO 20', 'syntax.unknownCommand'], // GO is a variable unless TO or SUB follows
    ['10 GO TO20', 'syntax.unknownCommand'],
    ['10 PRINT 1 > < 2', 'syntax.unexpected'],
  ])('%s', (line, message) => {
    expect(messages(line)).toEqual([message]);
  });

  it.each([
    '10 PRINT "unclosed',
    '10 ?"hi":\'comment',
    "10 PRINT 1 'comment",
    '10 PRINT 1:ELSE garbage ) here',
    '10 ELSE this line is skipped',
    '10 PRINT "a" 5:PRINT a b:PRINT 1E',
    '10 IF 1THEN PRINT "T"',
    '10 a = 5 : print a',
    '10 MASK ,1:CURSOR ,1',
    '10 PRINT 1::PRINT 2:',
    '10 |ANY.RSX,"text",@a,1+(2:|B',
    '10 DATA 1,"a:b",unquoted words (',
    // Accepted by the ROM, see the test against the ROM below.
    '10 PEN 1,1:PEN ,1:PEN #0,1,0:PEN #0,,1',
    '10 GRAPHICS PEN ,1',
    '10 MOVE 100,100,,1:DRAW 1,2,,1:PLOT 1,2,,1:MOVER 1,2,,1:DRAWR 1,2,,1:PLOTR 1,2,,1',
    '10 GO TO 10:go sub 10:GO   SUB 10',
    '10 IF 1 THEN GO TO 10 ELSE GO TO 10:IF 1 GO TO 10',
    '10 ON 1 GO TO 10:ON 1 GO SUB 10:ON ERROR GO TO 0:ON BREAK GO SUB 10:ON SQ(1) GO SUB 10',
    '10 AFTER 5 GO SUB 10:EVERY 5 GO SUB 10',
    '10 GO=5:PRINT GO',
    '10 PRINT 1 < > 2;1 < = 2;1 =  < 2;1 = > 2;"a" < > "b":IF 1 > = 2 THEN PRINT',
    '10 LIST #8',
  ])('accepts %s', (line) => {
    expect(checkListing(line)).toEqual([]);
  });

  it('hints at the missing space before a FOR or an IF condition', () => {
    expect(checkListing('10 FORI=1 TO 3')[0].params).toEqual({ name: 'FORI', keyword: 'FOR' });
    expect(checkListing('10 IFA=1 THEN 10')[0].params).toEqual({ name: 'IFA', keyword: 'IF' });
    expect(messages('10 TOTAL=5 PRINT')).toEqual(['syntax.unexpected']);
    expect(messages('10 ONE 1')).toEqual(['syntax.unknownCommand']);
  });

  it('checks the keywords with a syntax of their own', () => {
    expect(messages('10 LINE a$')).toEqual(['syntax.expected']);
    expect(messages('10 LINE INPUT a')).toEqual(['syntax.stringExpected']);
    expect(messages('10 SPEED PEN 1')).toEqual(['syntax.expected']);
    expect(messages('10 KEY DEF 1')).toEqual(['syntax.argsRange']);
    expect(messages('10 DIM a')).toEqual(['syntax.expected']);
    expect(messages('10 DEFINT ab')).toEqual(['syntax.expected']);
    expect(messages('10 MID$(a,1)="x"')).toEqual(['syntax.stringExpected']);
    expect(messages('10 IF a PRINT 1')).toEqual(['syntax.expected']);
    expect(messages('10 ON x PRINT')).toEqual(['syntax.expected']);
    expect(messages('10 ON BREAK GOSUB 99')).toEqual(['syntax.lineMissing']);
    expect(messages('10 AFTER 5 GOSUB')).toEqual(['syntax.lineNumberExpected']);
    expect(messages('10 NEXT 5')).toEqual(['syntax.variableExpected']);
    expect(messages('10 FOR 1=1 TO 2')).toEqual(['syntax.variableExpected']);
    expect(messages('10 READ 5')).toEqual(['syntax.variableExpected']);
    expect(messages('10 PRINT a(1')).toEqual(['syntax.missingBracket']);
    expect(messages('10 PRINT -"a"')).toEqual(['syntax.numberExpected']);
    expect(messages('10 PRINT "a" AND 1')).toEqual(['syntax.numberExpected']);
    expect(messages('10 PRINT 1 AND "a"')).toEqual(['syntax.numberExpected']);
    expect(messages('10 PRINT 1<"a"')).toEqual(['syntax.numberExpected']);
    expect(messages('10 PRINT LEFT$(1,1)')).toEqual(['syntax.stringExpected']);
    expect(messages('10 PRINT INSTR(1,2)')).toEqual(['syntax.stringExpected']);
    expect(messages('10 PRINT THEN')).toEqual(['syntax.unexpected']);
    expect(messages('10 PRINT #1;')).toEqual(['syntax.unexpected']);
    expect(messages('10 x=&')).toEqual(['syntax.unexpected']);
    expect(messages('10 x=,')).toEqual(['syntax.operandMissing']);
    expect(messages('10 x=')).toEqual(['syntax.operandMissing']);
    expect(messages('10 PRINT LEN')).toEqual(['syntax.expected']);
    expect(messages('10 PRINT USING "#" 5')).toEqual(['syntax.expected']);
    expect(messages('10 ABS')).toEqual(['syntax.notACommand']);
    expect(messages('10 = 5')).toEqual(['syntax.unexpected']);
    expect(messages('10 5')).toEqual(['syntax.unexpected']);
  });

  it('lets DEFSTR make plain names strings', () => {
    expect(checkListing('10 DEFSTR s\n20 s="x":t=s')).toEqual([]);
  });
});

describe('BASIC syntax check: the program as a whole', () => {
  it('reports a line without a number among numbered ones, and a line number out of range', () => {
    expect(checkListing('10 PRINT 1\nPRINT 2\n0 PRINT\n65536 PRINT')).toMatchObject([
      { line: 1, message: 'syntax.unnumberedLine', column: 0, length: 7 },
      { line: 2, message: 'syntax.lineNumberRange', column: 0, length: 1 },
      { line: 3, message: 'syntax.lineNumberRange', column: 0, length: 5 },
    ]);
  });

  it('warns of a line number used twice', () => {
    expect(checkListing('10 PRINT 1\n20 PRINT 2\n10 PRINT 3')).toMatchObject([
      {
        line: 2,
        number: 10,
        severity: 'warning',
        message: 'syntax.duplicateLine',
        params: { number: 10, other: 1 },
      },
    ]);
  });

  it('numbers a listing without numbers 10, 20, 30 for its references', () => {
    expect(checkListing('PRINT 1\nGOTO 30\n\nGOTO 40')).toMatchObject([
      { line: 3, number: 30, message: 'syntax.lineMissing', params: { target: 40 } },
    ]);
  });

  it('accepts the line references that exist, and ON ERROR GOTO 0', () => {
    expect(checkListing('10 GOSUB 20:ON ERROR GOTO 0:IF 1 THEN 10 ELSE 20\n20 RETURN')).toEqual([]);
  });

  it('warns of loops that do not match, in the order of the line numbers', () => {
    expect(checkListing('20 NEXT i\n10 FOR i=1 TO 2')).toEqual([]);
    expect(checkListing('10 NEXT\n20 FOR i=1 TO 2\n30 NEXT j\n40 WEND\n50 WHILE 1')).toMatchObject([
      { line: 0, severity: 'warning', message: 'syntax.nextWithoutFor', column: 3, length: 4 },
      { line: 1, severity: 'warning', message: 'syntax.forNotClosed', params: { name: 'I' } },
      { line: 2, severity: 'warning', message: 'syntax.nextWithoutFor' },
      { line: 3, severity: 'warning', message: 'syntax.wendWithoutWhile' },
      { line: 4, severity: 'warning', message: 'syntax.whileNotClosed' },
    ]);
    expect(checkListing('10 FOR i%=1 TO 2:IF i% THEN NEXT ELSE NEXT i')).toEqual([]);
  });

  it('checks 1000 lines well within the 300 ms the editor waits', () => {
    const lines = Array.from(
      { length: 1000 },
      (_, i) =>
        `${(i + 1) * 10} FOR i=1 TO 10:PRINT "line";i*2+LEN("abc"):NEXT:IF i>5 THEN ${(i + 1) * 10} ELSE GOSUB 10`,
    ).join('\n');
    expect(checkListing(lines)).toEqual([]);
    const times = [0, 1, 2]
      .map(() => {
        const start = performance.now();
        checkListing(lines);
        return performance.now() - start;
      })
      .sort((a, b) => a - b);
    // 20 to 60 ms on a desktop: the median of three leaves room for slow CI machines and coverage.
    expect(times[1]).toBeLessThan(300);
  });

  it('has an English text for every message', () => {
    for (const message of SYNTAX_MESSAGES) expect(en[message]).toBeTypeOf('string');
  });
});

describe('the syntax check in the editor', () => {
  const t = (key: string, params: Readonly<Record<string, string | number>> = {}): string =>
    `${key}${JSON.stringify(params)}`;
  const listing = '10 PRIMT "x"\n20 FOR i=1 TO\n30 NEXT j';
  const found = checkListing(listing);

  it('marks each line once, an error before a warning', () => {
    const diagnostics: Diagnostic[] = [
      { line: 2, column: 0, length: 1, severity: 'warning', message: 'syntax.nextWithoutFor', params: {} },
      { line: 2, column: 3, length: 1, severity: 'error', message: 'syntax.unexpected', params: {} },
      { line: 0, column: 0, length: 1, severity: 'warning', message: 'syntax.whileNotClosed', params: {} },
    ];
    expect(
      lineMarks(diagnostics).map(({ line, severity, problems }) => [line, severity, problems.length]),
    ).toEqual([
      [0, 'warning', 1],
      [2, 'error', 2],
    ]);
  });

  it('counts and sums up the problems', () => {
    expect(counts(found)).toEqual({ errors: 2, warnings: 1 });
    expect(summary(found, t)).toBe('editor.check.count{"errors":2,"warnings":1}');
    expect(summary([], t)).toBe('editor.check.ok{}');
  });

  it('says where and what, with columns counted from 1', () => {
    expect(place(found[0], t)).toBe('editor.check.line{"number":10,"column":4}');
    expect(place({ ...found[0], number: undefined }, t)).toBe('editor.check.row{"row":1,"column":4}');
    expect(describeProblem(found[0], t)).toBe(
      'editor.check.item{"severity":"editor.check.error{}","place":"editor.check.line{\\"number\\":10,\\"column\\":4}","message":"syntax.unknownCommand{\\"name\\":\\"PRIMT\\"}"}',
    );
    expect(describeProblem(found[2], t)).toContain('editor.check.warning');
  });

  it('selects the characters of a problem', () => {
    const select = (problem: Diagnostic): string => {
      const { start, end } = selection(listing, problem);
      return listing.slice(start, end);
    };
    expect(select(found[0])).toBe('PRIMT');
    expect(select(found[2])).toBe('NEXT j');
    // At the end of a line, the cursor goes after its last character.
    expect(selection(listing, found[1])).toEqual({ start: 26, end: 26 });
    // A line past the end of the text: the last line.
    expect(selection('10 PRINT', { ...found[0], line: 5 })).toEqual({ start: 3, end: 8 });
  });
});

/**
 * The cases above, typed on the emulated CPC 6128 with its real ROM: a line
 * the checker refuses stops the program with an error, a line it accepts runs.
 */
describe('BASIC syntax check against the BASIC 1.1 ROM', () => {
  let cpc: Cpc;
  let input: KeyboardInput;
  /** Where the test keeps ERR after a run (in the free memory below HIMEM). */
  const RESULT = 0x9000;
  /** Nothing in RESULT: the program ran to its end. */
  const NO_ERROR = 255;
  const ERROR_CODES = { none: 0, syntax: 2, lineMissing: 8, typeMismatch: 13, operandMissing: 22 } as const;
  /**
   * The Ready prompt with lines 1 and 65000 typed, which keep ERR in RESULT:
   * ON ERROR GOTO traps a "Syntax error" as well as the others. Typed once,
   * each test starts from it.
   */
  let trap: Uint8Array;

  const type = (text: string, seconds: number): void => {
    input.typeText(text);
    while (input.pending > 0) cpc.run(CPU_CLOCK / 50);
    cpc.run(seconds * CPU_CLOCK);
  };
  /** Runs a program and returns the ROM's error code (ERR), 0 when it ran to its end. */
  const run = (program: string): number => {
    cpc.memory.ram[RESULT] = NO_ERROR;
    type(`${program}\nRUN\n`, 1);
    return cpc.memory.ram[RESULT] === NO_ERROR ? ERROR_CODES.none : cpc.memory.ram[RESULT];
  };

  beforeAll(() => {
    ({ cpc, input } = readyCpc());
    type(`1 ON ERROR GOTO 65000\n65000 POKE &${RESULT.toString(16)},ERR:END\n`, 0.2);
    trap = saveSnapshot(cpc);
  });

  beforeEach(() => {
    ({ cpc, input } = readyCpc(trap));
  });

  it.each([
    ['10 PRIMT "HELLO"', ERROR_CODES.syntax],
    ['10 FORI=1TO3:PRINTI:NEXT', ERROR_CODES.syntax],
    ['10 GOTO 100', ERROR_CODES.lineMissing],
    ['10 PRINT LEN(5)', ERROR_CODES.typeMismatch],
    ['10 PRINT 1+', ERROR_CODES.operandMissing],
    ['10 PRINT 1><2', ERROR_CODES.syntax],
    ['10 DEF FNsq(x)=x*x', ERROR_CODES.syntax],
    ['10 PRINT POS(0)', ERROR_CODES.syntax],
    ['10 PRINT 1:ELSE garbage ) here', ERROR_CODES.none],
    ['10 MASK ,1:CURSOR ,1:PRINT "a" 5', ERROR_CODES.none],
    ['10 PEN 1,1:PEN ,1:PEN #0,1,0:PEN #0,,1:GRAPHICS PEN ,1', ERROR_CODES.none],
    ['10 MOVE 100,100,,1:DRAW 1,2,,1:PLOT 1,2,,1:MOVER 1,2,,1:DRAWR 1,2,,1:PLOTR 1,2,,1', ERROR_CODES.none],
    ['10 GO TO 20\n20 GO SUB 30:IF 1 THEN GO TO 40\n30 RETURN\n40 ON 1 GO SUB 30', ERROR_CODES.none],
    ['10 AFTER 50 GO SUB 20:ON ERROR GO TO 0:END\n20 RETURN', ERROR_CODES.none],
    ['10 PRINT 1 < > 2;1 = < 2:IF 1 > = 2 THEN PRINT', ERROR_CODES.none],
    ['10 LIST #8', ERROR_CODES.none], // LIST ends the program, without an error to trap
    ['10 PEN', ERROR_CODES.operandMissing],
    ['10 PEN #1', ERROR_CODES.operandMissing],
    ['10 MOVE 1,2,,', ERROR_CODES.operandMissing],
    ['10 MASK', ERROR_CODES.operandMissing],
    ['10 CURSOR 1,', ERROR_CODES.operandMissing],
    ['10 GO 20', ERROR_CODES.syntax],
    ['10 GO TO20', ERROR_CODES.syntax],
    ['10 PRINT 1 > < 2', ERROR_CODES.syntax],
  ])('%s', (program, code) => {
    expect(run(program)).toBe(code);
    expect(checkListing(program).length > 0).toBe(code !== ERROR_CODES.none);
  });

  it('runs a valid listing of the corpus to its end', () => {
    // Loaded from a disc rather than typed: typing 700 characters takes minutes under coverage.
    // Loading an ASCII listing and running it take a few seconds of the CPC's time.
    const listing = RUNNABLE[5];
    const run = runBasic(listing, {
      file: 'corpus.bas',
      steps: [{ wait: 10 }],
      snapshot: readySnapshot(),
      picture: false,
    });
    expect(run.errors).toEqual([]);
    expect(run.ended).toBe(true);
    expect(checkListing(listing)).toEqual([]);
  });
});
