import { describe, expect, it } from 'vitest';
import { decodeReal, detokenize, formatReal, PROGRAM_START } from '../src/basic/detokenize';
import { readListing } from '../src/basic/listing';
import { amsdosHeader, FILE_TYPE } from '../src/disk/amsdos';

/** A tokenised line: its length word, its number, the tokens, then 0. */
function line(number: number, ...tokens: number[]): number[] {
  const length = tokens.length + 5;
  return [length & 0xff, length >> 8, number & 0xff, number >> 8, ...tokens, 0];
}

/** A program: its lines, then the 0 length that ends it. */
const program = (...lines: number[][]): Uint8Array => Uint8Array.from([...lines.flat(), 0, 0]);
/** The text of a line 10 holding these tokens, without its number. */
const listOne = (...tokens: number[]): string => detokenize(program(line(10, ...tokens)))[0].slice(3);
const text = (s: string): number[] => Array.from(s, (c) => c.charCodeAt(0));
/** A variable as BASIC 1.1 stores it: its type, a 2-byte offset, its name ending with bit 7 set. */
const variable = (type: number, name: string): number[] => {
  const chars = text(name);
  chars[chars.length - 1] |= 0x80;
  return [type, 0, 0, ...chars];
};

describe('the BASIC 1.1 detokeniser', () => {
  it('lists each line with its number, and stops at the zero length', () => {
    const bytes = program(line(10, 0x8a), line(65535, 0x98));
    expect(detokenize(bytes)).toEqual(['10 CLS', '65535 END']);
    expect(detokenize(Uint8Array.of(0, 0, 1, 2, 3))).toEqual([]);
    expect(detokenize(new Uint8Array())).toEqual([]);
  });

  it('rejects a line that runs past the end of the file', () => {
    expect(() => detokenize(Uint8Array.of(0x20, 0, 10, 0, 0x8a, 0))).toThrow(/past the end/);
    expect(() => detokenize(Uint8Array.of(2, 0, 10, 0))).toThrow(/past the end/);
  });

  it('lists the keywords 0x80-0xFE and the functions after 0xFF', () => {
    // A line as SAVE writes "10 PRINT#8,a": PRINT, #, the number 8, a comma, then the variable a.
    expect(listOne(0xbf, 0x23, 0x16, 0x2c, ...variable(0x0d, 'a'))).toBe('PRINT#8,a');
    expect(listOne(0x80, 0xa7, 0xd9, 0xe1, 0xed)).toBe('AFTER LIST WRITE CURSOR USING');
    expect(listOne(0xb4)).toBe('ON ERROR GOTO 0');
    expect(listOne(0x9f, 0x20, 0x1e, 100, 0)).toBe('GOSUB 100');
    expect(listOne(0xff, 0x00, 0x28, 0x0f, 0x29)).toBe('ABS(1)');
    expect(listOne(0xff, 0x43, 0x2b, 0xff, 0x7f)).toBe('INKEY$+VPOS');
    expect(listOne(0xff, 0x75, 0x28, 0x22, 0x61, 0x22, 0x29)).toBe('LEFT$("a")');
  });

  it('puts a space between words, but not before symbols', () => {
    // "IF a>=b THEN 20 ELSE 30" as typed, spaces included.
    const tokens = [0xa1, 0x20, ...variable(0x0d, 'a'), 0xf0, ...variable(0x0d, 'b'), 0x20, 0xeb];
    expect(listOne(...tokens, 0x20, 0x1e, 20, 0, 0x01, 0x97, 0x20, 0x1e, 30, 0)).toBe(
      'IF a>=b THEN 20 ELSE 30',
    );
    // Without the spaces in the file, LIST adds them between words: "PRINTa" lists as "PRINT a".
    expect(listOne(0xbf, ...variable(0x0d, 'a'))).toBe('PRINT a');
    expect(listOne(0xbf, 0x18)).toBe('PRINT 10');
    expect(listOne(...variable(0x0d, 'x'), 0xfa, ...variable(0x0d, 'y'))).toBe('x AND y');
    expect(listOne(...variable(0x0d, 'x'), 0xef, 0xfe, 0x0f)).toBe('x=NOT 1');
    expect(listOne(...variable(0x0d, 'x'), 0xf4, 0x0f, 0xf6, 0x10, 0xf9, 0x11, 0xf8, 0x12)).toBe(
      'x+1*2\\3^4',
    );
    expect(listOne(0xf1, 0xf2, 0xf3, 0xee, 0xf5, 0xf7)).toBe('<<><=>-/');
    // A keyword ending in $ does not need the space: MID$(.
    expect(listOne(0xac, ...variable(0x0d, 'a'))).toBe('MID$a');
    // FN is followed by the name of the function: DEF FNa(x).
    expect(listOne(0x8d, 0x20, 0xe4, ...variable(0x0d, 'a'))).toBe('DEF FNa');
    expect(listOne(0xa3, ...text('a$'))).toBe('INPUT a$');
    expect(listOne(0xa3, ...text('.!%'))).toBe('INPUT .!%');
  });

  it('lists a statement separator, and hides the one stored before ELSE', () => {
    expect(listOne(0x8a, 0x01, 0x87)).toBe('CLS:CLG');
    expect(listOne(0x8a, 0x01, 0x97, 0x87)).toBe('CLS ELSE CLG');
    expect(listOne(...variable(0x0d, 'a'), 0x01, 0x1e, 10, 0)).toBe('a:10');
  });

  it('keeps REM and comments as typed, keywords and all', () => {
    expect(listOne(0xc5, ...text(' hello : PRINT "x'))).toBe('REM hello : PRINT "x');
    // ' after a statement is stored as ":'", and listed without the colon.
    expect(listOne(0x8a, 0x20, 0x01, 0xc0, ...text('clear it'))).toBe("CLS 'clear it");
    expect(listOne(0x01, 0xc0, ...text(' note'))).toBe("' note");
    // A stray ' token (never written by BASIC) is listed as the symbol.
    expect(listOne(0xc0, 0x8a)).toBe("'CLS");
  });

  it('lists DATA and strings as typed', () => {
    expect(listOne(0x8c, ...text(' 1, 2,"a:b", c'))).toBe('DATA 1, 2,"a:b", c');
    expect(listOne(0xbf, ...text('"PRINT: x" '), ...variable(0x0d, 'a'))).toBe('PRINT"PRINT: x" a');
    // An unclosed string runs to the end of the line.
    expect(listOne(0xbf, ...text('"open'))).toBe('PRINT"open');
  });

  it('lists variables with their type suffix', () => {
    expect(listOne(...variable(0x02, 'count'), 0xef, 0x0f)).toBe('count%=1');
    expect(listOne(...variable(0x03, 'name'), 0xef, ...text('"x"'))).toBe('name$="x"');
    expect(listOne(...variable(0x04, 'big'), 0xef, 0x10)).toBe('big!=2');
    expect(listOne(...variable(0x0b, 'i'), 0xfa, ...variable(0x0c, 's'))).toBe('i AND s');
    expect(listOne(0xbf, ...variable(0x03, 'a'), 0x2c, ...variable(0x02, 'b'))).toBe('PRINT a$,b%');
  });

  it('lists the numbers in each of their forms', () => {
    expect(listOne(0x0e, 0x2c, 0x17, 0x2c, 0x18)).toBe('0,9,10');
    expect(listOne(0x19, 255)).toBe('255');
    expect(listOne(0x1a, 0xff, 0x7f, 0x2c, 0x1a, 0x00, 0x80)).toBe('32767,-32768');
    expect(listOne(0x1b, 0x05, 0x00, 0x2c, 0x1b, 0, 0)).toBe('&X101,&X0');
    expect(listOne(0x1c, 0xff, 0x00, 0x2c, 0x1c, 0xcd, 0xab)).toBe('&FF,&ABCD');
    expect(listOne(0x1e, 0x10, 0x27)).toBe('10000');
    // 1.5: mantissa &40000000 (top bit holds the sign), exponent &81.
    expect(listOne(0x1f, 0, 0, 0, 0x40, 0x81)).toBe('1.5');
  });

  it('lists a line pointer left by a GOTO as the line number it points to', () => {
    // Line 20 starts 10 bytes into the program; the pointer is to the byte before it.
    const pointer = PROGRAM_START + 10 - 1;
    const bytes = program(line(10, 0xa0, 0x20, 0x1d, pointer & 0xff, pointer >> 8), line(20, 0x98));
    expect(detokenize(bytes)).toEqual(['10 GOTO 20', '20 END']);
    const wild = program(line(10, 0xa0, 0x1d, 0, 0));
    expect(() => detokenize(wild)).toThrow(/outside/);
  });

  it('lists RSX commands', () => {
    expect(listOne(0x7c, 0x00, ...text('DIS'), 0x43 | 0x80, 0x01, 0x7c, 0, 0x41 | 0x80)).toBe('|DISC:|A');
    expect(listOne(0x7c, 0x00, 0xc3, 0x2c, 0x0f)).toBe('|C,1');
    // The ROM lists the bytes after a non-zero second byte as they come.
    expect(listOne(0x7c, 0x05, ...text('ab'))).toBe('| ab');
  });

  it('reports tokens BASIC 1.1 does not have, and cut lines', () => {
    expect(() => listOne(0xe2)).toThrow(/Unknown BASIC token &E2/);
    expect(() => listOne(0xff, 0x30)).toThrow(/Unknown BASIC function &FF &30/);
    // A line whose number is cut by the end of the line.
    expect(() => detokenize(Uint8Array.of(7, 0, 10, 0, 0x19, 0, 0))).not.toThrow();
    expect(() => detokenize(Uint8Array.of(6, 0, 10, 0, 0x1a, 0, 0, 0))).toThrow(/cut short/);
    // A real constant (5 bytes) cut short, at the end of the file or with a line after it.
    expect(() => detokenize(Uint8Array.of(8, 0, 10, 0, 0x1f, 0, 0, 0))).toThrow(/cut short/);
    expect(() => detokenize(Uint8Array.of(8, 0, 10, 0, 0x1f, 0, 0, 0, 6, 0, 20, 0, 0x8a, 0))).toThrow(
      /cut short/,
    );
  });
});

describe('BASIC numbers', () => {
  const real = (...bytes: number[]): number => decodeReal(Uint8Array.from(bytes), 0);

  it('decodes the 5-byte real format', () => {
    expect(real(0, 0, 0, 0, 0)).toBe(0);
    expect(real(0, 0, 0, 0, 0x81)).toBe(1);
    expect(real(0, 0, 0, 0x80, 0x81)).toBe(-1);
    expect(real(0, 0, 0, 0x40, 0x81)).toBe(1.5);
    expect(real(0, 0, 0, 0, 0x80)).toBe(0.5);
    expect(real(0xa2, 0xda, 0x0f, 0x49, 0x82)).toBeCloseTo(Math.PI, 9);
  });

  it('prints them as BASIC does: 9 digits, fixed up to 9 digits long', () => {
    // Each pair was checked against LIST on the CPC 6128 firmware.
    const cases: [number, string][] = [
      [0, '0'],
      [1.5, '1.5'],
      [0.5, '0.5'],
      [0.001, '0.001'],
      [1e-5, '0.00001'],
      [1e-9, '0.000000001'],
      [1e-10, '1E-10'],
      [1.5e-9, '1.5E-09'],
      [0.012345678, '0.012345678'],
      [0.0123456789, '1.23456789E-02'],
      [123456789, '123456789'],
      [1234567890, '1.23456789E+09'],
      [1e9, '1E+09'],
      [100000000, '100000000'],
      [12345.6789, '12345.6789'],
      [1 / 3, '0.333333333'],
      [1.5e38, '1.5E+38'],
      [-2.25, '-2.25'],
    ];
    for (const [value, shown] of cases) expect(formatReal(value), String(value)).toBe(shown);
  });
});

describe('BASIC files read from a disc', () => {
  const tokenised = program(line(10, 0xbf, 0x20, ...text('"HI"')), line(20, 0x98));
  const withHeader = (type: number, data: Uint8Array): Uint8Array => {
    const header = amsdosHeader('P.BAS', data.length, { type, load: PROGRAM_START });
    return Uint8Array.from([...header, ...data, 0x1a, 0x1a]);
  };

  it('lists a tokenised program', () => {
    expect(readListing(withHeader(FILE_TYPE.basic, tokenised))).toBe('10 PRINT "HI"\n20 END\n');
  });

  it('reads an ASCII file up to its end-of-file mark', () => {
    const ascii = Uint8Array.from([...text('10 CLS\r\n20 PRINT "A"\r\n'), 0x1a, 0x1a, 0x1a]);
    expect(readListing(ascii)).toBe('10 CLS\n20 PRINT "A"\n');
    expect(readListing(Uint8Array.from(text('10 CLS\r20 END')))).toBe('10 CLS\n20 END');
  });

  it('refuses protected programs and binary files', () => {
    expect(() => readListing(withHeader(FILE_TYPE.protectedBasic, tokenised))).toThrow(/protected/);
    expect(() => readListing(withHeader(FILE_TYPE.binary, tokenised))).toThrow(/Not a BASIC program/);
  });
});
