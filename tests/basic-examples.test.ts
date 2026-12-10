import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { EXAMPLES, exampleFiles, loadExamples } from '../scripts/build-basic';
import { basicErrors, bootedCpc, EXAMPLE_KEYS, programOutput, runBasic } from '../scripts/run-basic';
import {
  exampleDiscName,
  exampleHeader,
  exampleListing,
  loadExample,
  loadExampleList,
  MAX_EXAMPLE_LINES,
  parseExampleList,
} from '../src/ui/basic-examples';
import { readEditorState } from '../src/ui/basic-files';

/**
 * The BASIC examples of basic/ (issue #67): each one follows the rules of
 * the folder, and runs on the emulated CPC 6128 without a BASIC error.
 *
 * How an error is seen: every character the firmware prints goes through
 * TXT OUTPUT (&BB5A), BASIC's error messages too. scripts/run-basic.ts keeps
 * them from RUN to the Ready prompt that ends a program, whatever the screen
 * mode, colours or scrolling, and looks for the 32 error messages of BASIC 1.1.
 */
const files = exampleFiles();

describe('the examples of basic/', () => {
  it('are 15 to 20 programs', () => {
    expect(files.length).toBeGreaterThanOrEqual(15);
    expect(files.length).toBeLessThanOrEqual(20);
  });

  it.each(files)('%s has a kebab-case name, a REM header and under 100 lines', (file) => {
    const text = readFileSync(join(EXAMPLES, file), 'utf8');
    const listing = exampleListing(file, text);
    expect(listing.lines).toBeLessThan(100);
    expect(listing.title).toMatch(/^[A-Z]/);
    expect(listing.description.length).toBeGreaterThan(20);
    // Every line is numbered: the editor's Start and RUN"NAME load them as they are.
    for (const line of text.trimEnd().split('\n')) expect(line).toMatch(/^\d+ \S/);
  });

  it('get different names on the CPC disc', () => {
    const names = files.map(exampleDiscName);
    expect(new Set(names).size).toBe(names.length);
  });

  it('build the index the editor reads', () => {
    const examples = loadExamples();
    expect(examples.map(({ listing }) => listing.file)).toEqual(files);
    expect(examples[0].listing).toMatchObject({ lines: expect.any(Number) as number });
  });
});

describe('the examples on the CPC 6128', () => {
  let snapshot: Uint8Array;

  beforeAll(() => {
    snapshot = bootedCpc();
    // Booting the firmware takes a while under coverage.
  }, 60_000);

  it('sees a BASIC error, whatever the mode', () => {
    const run = runBasic('10 MODE 2:INK 1,0:PRINT "x"\n20 GOTO 100\n', {
      file: 'broken.bas',
      steps: [{ wait: 3 }],
      snapshot,
    });
    expect(run.ended).toBe(true);
    expect(run.errors).toEqual(['Line does not exist in 20']);
  });

  it.each(files)(
    'runs %s without a BASIC error',
    (file) => {
      const run = runBasic(readFileSync(join(EXAMPLES, file), 'utf8'), {
        file,
        steps: EXAMPLE_KEYS,
        snapshot,
      });
      expect(run.printed).not.toContain('not found');
      expect(run.errors).toEqual([]);
      // Under coverage the firmware runs several times slower.
    },
    120_000,
  );
});

describe('basic-examples.ts', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads the title and the description of the REM header', () => {
    const header = exampleHeader(
      '10 REM Snake\r\n20 REM A game\r\n30 REM to play.\r\n40 REM\r\n50 REM not this\r\n',
    );
    expect(header).toEqual({ title: 'Snake', description: 'A game to play.' });
    expect(exampleHeader('10 rem Snake\n20 rem Eats apples\n30 PRINT\n')).toEqual({
      title: 'Snake',
      description: 'Eats apples',
    });
  });

  it('refuses an example without a title or a description', () => {
    expect(() => exampleHeader('10 PRINT "HI"\n')).toThrow(/title/);
    expect(() => exampleHeader('10 REM Snake\n20 PRINT\n')).toThrow(/what it shows/);
    expect(() => exampleListing('Snake.bas', '10 REM A\n20 REM B\n')).toThrow(/lower-case/);
    const long = `10 REM A\n20 REM B\n${'30 PRINT\n'.repeat(MAX_EXAMPLE_LINES)}`;
    expect(() => exampleListing('long.bas', long)).toThrow(/at most 99/);
  });

  it('remembers an opened example as where the listing comes from', () => {
    expect(readEditorState('{"source":{"kind":"example","name":"Snake"},"filename":"SNAKE.BAS"}')).toEqual({
      source: { kind: 'example', name: 'Snake' },
      changed: false,
      filename: 'SNAKE.BAS',
    });
  });

  it('names an example on the disc as AMSDOS wants it', () => {
    expect(exampleDiscName('bouncing-ball.bas')).toBe('BOUNCING.BAS');
    expect(exampleDiscName('snake.bas')).toBe('SNAKE.BAS');
    expect(exampleDiscName('3d.bas')).toBe('3D.BAS');
    expect(exampleDiscName('---.bas')).toBe('EXAMPLE.BAS');
  });

  it('keeps the well-formed entries of the index', () => {
    const good = { file: 'snake.bas', title: 'Snake', description: 'A game', lines: 50 };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(parseExampleList([good, { ...good, file: '../x.bas' }, { ...good, title: '' }, null])).toEqual([
      good,
    ]);
    expect(warn).toHaveBeenCalledTimes(3);
    expect(() => parseExampleList({})).toThrow(/not a list/);
  });

  it('fetches the index and the listings next to the page', async () => {
    const entry = { file: 'snake.bas', title: 'Snake', description: 'A game', lines: 50 };
    const fetch = vi.fn((url: string) =>
      Promise.resolve(
        url.endsWith('index.json')
          ? new Response(JSON.stringify([entry]))
          : url.endsWith('snake.bas')
            ? new Response('10 REM Snake\n')
            : new Response('', { status: 404, statusText: 'Not Found' }),
      ),
    );
    vi.stubGlobal('fetch', fetch);
    expect(await loadExampleList()).toEqual([entry]);
    expect(fetch).toHaveBeenCalledWith('./basic/index.json');
    expect(await loadExample('snake.bas', 'x/')).toBe('10 REM Snake\n');
    await expect(loadExample('gone.bas')).rejects.toThrow('./basic/gone.bas: 404 Not Found');
  });
});

describe('run-basic.ts', () => {
  it('keeps what a program printed, up to the Ready prompt', () => {
    expect(programOutput('A\r\nReady\r\n7\r\nSyntax error\r\n')).toBe('A\r\nReady\r\n');
    // After a LOCATE the prompt follows the program's last text on the same line.
    expect(programOutput('DRAWRReady\r\n7\r\nLine does not exist\r\n')).toBe('DRAWRReady\r\n');
    expect(programOutput('still running')).toBe('still running');
  });

  it('finds the error messages of BASIC 1.1', () => {
    expect(basicErrors('Hello\r\nType mismatch in 40\r\nDivision by zero\r\nOK')).toEqual([
      'Type mismatch in 40',
      'Division by zero',
    ]);
    expect(basicErrors('Higher!\r\nLower!')).toEqual([]);
  });
});
