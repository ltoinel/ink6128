/**
 * Turns a tokenised Locomotive BASIC 1.1 program (as SAVE"NAME" writes it) back
 * into the listing LIST shows on the CPC.
 *
 * The token tables and the spacing rules are those of the BASIC 1.1 ROM of the
 * CPC 6128: its keyword lists by initial letter (pointers at &E418), its table
 * of symbols (&E736) and its LIST routine (&E23D-&E3A7), which puts a space
 * between a keyword, a variable or a number and a letter or digit that follows.
 * The CPCWiki pages "Locomotive BASIC" and "BASIC tokens" describe the same
 * format.
 */

/** Where BASIC 1.1 keeps the program in memory, and the load address of its files. */
export const PROGRAM_START = 0x170;

/** A line: its length word (0 ends the program), its number, its tokens, then 0. */
const LINE_HEADER_SIZE = 4;
const END_OF_LINE = 0x00;
/** The statement separator ':' (also stored, but not listed, before ELSE and '). */
const STATEMENT_SEPARATOR = 0x01;
/**
 * Variables: a type byte, a 2-byte offset, then the name with bit 7 set on its
 * last letter. 0x02, 0x03 and 0x04 are listed with their suffix (% $ !);
 * from 0x0B on, the variable has no suffix (its type comes from DEFINT and the like).
 */
const VARIABLE_PLAIN = 0x0b;
const VARIABLE_OFFSET_SIZE = 2;
/** 0x0E-0x18 are the numbers 0 to 10. */
const SMALL_NUMBER = 0x0e;
const NUMBER_8_BIT = 0x19;
const NUMBER_BINARY = 0x1b;
const NUMBER_HEX = 0x1c;
/** A line number turned into the address of the line, once a GOTO has run. */
const LINE_POINTER = 0x1d;
const LINE_NUMBER = 0x1e;
const NUMBER_REAL = 0x1f;
const FIRST_CHARACTER = 0x20;
/** An RSX command: '|', a byte, then the name with bit 7 set on its last letter. */
const RSX = 0x7c;
const FIRST_KEYWORD = 0x80;
const ELSE = 0x97;
const COMMENT = 0xc0;
const REM = 0xc5;
const FN = 0xe4;
/** The next byte is a function (ABS, LEFT$, INKEY$…). */
const FUNCTION_PREFIX = 0xff;
const LAST_CHARACTER_BIT = 0x80;
const CHARACTER_MASK = 0x7f;
/** The pointer of LINE_POINTER is 3 bytes before the line number (on the end of the line before). */
const POINTER_TO_LINE_NUMBER = 3;
const QUOTE = 0x22;

/** Keywords 0x80-0xFE, from the keyword lists of the BASIC 1.1 ROM. */
const KEYWORDS: Readonly<Partial<Record<number, string>>> = {
  ...tokens(
    0x80,
    'AFTER,AUTO,BORDER,CALL,CAT,CHAIN,CLEAR,CLG,CLOSEIN,CLOSEOUT,CLS,CONT,DATA,DEF,DEFINT,DEFREAL,DEFSTR,DEG,DELETE,DIM,DRAW,DRAWR,EDIT,ELSE,END,ENT,ENV,ERASE,ERROR,EVERY,FOR,GOSUB,GOTO,IF,INK,INPUT,KEY,LET,LINE,LIST,LOAD,LOCATE,MEMORY,MERGE,MID$,MODE,MOVE,MOVER,NEXT,NEW,ON,ON BREAK,ON ERROR GOTO 0,ON SQ,OPENIN,OPENOUT,ORIGIN,OUT,PAPER,PEN,PLOT,PLOTR,POKE,PRINT',
  ),
  ...tokens(
    0xc1,
    'RAD,RANDOMIZE,READ,RELEASE,REM,RENUM,RESTORE,RESUME,RETURN,RUN,SAVE,SOUND,SPEED,STOP,SYMBOL,TAG,TAGOFF,TROFF,TRON,WAIT,WEND,WHILE,WIDTH,WINDOW,WRITE,ZONE,DI,EI,FILL,GRAPHICS,MASK,FRAME,CURSOR',
  ),
  ...tokens(0xe3, 'ERL,FN,SPC,STEP,SWAP'),
  ...tokens(0xea, 'TAB,THEN,TO,USING'),
  ...tokens(0xfa, 'AND,MOD,OR,XOR,NOT'),
};

/** Symbols, listed without a space before them (the ROM's table at &E736). */
const SYMBOLS: Readonly<Partial<Record<number, string>>> = {
  [COMMENT]: "'",
  ...tokens(0xee, '>,=,>=,<,<>,<=,+,-,*,/,^,\\'),
};

/** Functions, after the 0xFF prefix. */
const FUNCTIONS: Readonly<Partial<Record<number, string>>> = {
  ...tokens(
    0x00,
    'ABS,ASC,ATN,CHR$,CINT,COS,CREAL,EXP,FIX,FRE,INKEY,INP,INT,JOY,LEN,LOG,LOG10,LOWER$,PEEK,REMAIN,SGN,SIN,SPACE$,SQ,SQR,STR$,TAN,UNT,UPPER$,VAL',
  ),
  ...tokens(0x40, 'EOF,ERR,HIMEM,INKEY$,PI,RND,TIME,XPOS,YPOS,DERR'),
  ...tokens(0x71, 'BIN$,DEC$,HEX$,INSTR,LEFT$,MAX,MIN,POS,RIGHT$,ROUND,STRING$,TEST,TESTR,COPYCHR$,VPOS'),
};

/** Tokens numbered from first, for the comma-separated names. */
function tokens(first: number, names: string): Partial<Record<number, string>> {
  return Object.fromEntries(names.split(',').map((name, i) => [first + i, name]));
}

/** The words the BASIC 1.1 tokeniser turns into a keyword token (ON BREAK and the like are ON then a word). */
export const KEYWORD_NAMES: ReadonlySet<string> = new Set(
  Object.values(KEYWORDS).filter((name): name is string => name !== undefined && !name.includes(' ')),
);

/** The words it turns into a function token (after the 0xFF prefix). */
export const FUNCTION_NAMES: ReadonlySet<string> = new Set(
  Object.values(FUNCTIONS).filter((name): name is string => name !== undefined),
);

/** BASIC prints up to 9 significant digits, and a number in fixed notation up to 9 digits long. */
const SIGNIFICANT_DIGITS = 9;
const MAX_FIXED_DIGITS = 9;
const REAL_SIZE = 5;
const EXPONENT_BIAS = 128;
const MANTISSA_BITS = 32;

/**
 * A 5-byte real: a 32-bit mantissa (little-endian, its top bit replaced by the
 * sign) and an exponent biased by 128; the value is 0.1mmm… (binary) × 2^exp.
 */
export function decodeReal(bytes: Uint8Array, at: number): number {
  const exponent = bytes[at + 4];
  if (exponent === 0) return 0;
  const top = bytes[at + 3];
  const mantissa =
    ((top | LAST_CHARACTER_BIT) << 24) + (bytes[at + 2] << 16) + (bytes[at + 1] << 8) + bytes[at];
  const magnitude = (mantissa >>> 0) * 2 ** (exponent - EXPONENT_BIAS - MANTISSA_BITS);
  return top & LAST_CHARACTER_BIT ? -magnitude : magnitude;
}

/**
 * A number as BASIC prints it, without the space for the sign: 9 significant
 * digits, in fixed notation when that takes at most 9 digits (0.000000001,
 * 123456789), otherwise as 1.23456789E+09 or 1E-10.
 */
export function formatReal(value: number): string {
  if (value === 0) return '0';
  const sign = value < 0 ? '-' : '';
  const [mantissa = '', power = '0'] = Math.abs(value)
    .toExponential(SIGNIFICANT_DIGITS - 1)
    .split('e');
  const digits = mantissa.replace('.', '').replace(/0+$/, '');
  /** The position of the decimal point after the first digit: 0.ddd × 10^point. */
  const point = Number(power) + 1;
  const fixedDigits = point > 0 ? Math.max(point, digits.length) : digits.length - point;
  if (fixedDigits > MAX_FIXED_DIGITS) {
    const exponent = point - 1;
    const fraction = digits.length > 1 ? `.${digits.slice(1)}` : '';
    const exponentText = `${exponent < 0 ? '-' : '+'}${String(Math.abs(exponent)).padStart(2, '0')}`;
    return `${sign}${digits[0]}${fraction}E${exponentText}`;
  }
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`;
  const whole = digits.slice(0, point).padEnd(point, '0');
  const fraction = digits.slice(point);
  return `${sign}${whole}${fraction ? `.${fraction}` : ''}`;
}

const isLetter = (code: number): boolean => /[A-Za-z]/.test(String.fromCharCode(code));
const isDigit = (code: number): boolean => code >= 0x30 && code <= 0x39;
/** The ROM's test (&FF9C) for a character that must not touch a keyword, a variable or a number. */
const isWordCharacter = (code: number): boolean => isLetter(code) || isDigit(code) || code === 0x2e;
/** The type suffixes ! $ %, which also get that space (&E0D1). */
const isSuffix = (code: number): boolean => code === 0x21 || code === 0x24 || code === 0x25;

/** Lists one line of a tokenised program, as the ROM's LIST routine does. */
class LineLister {
  private text = '';
  /** The last thing listed was a keyword, variable or number ending in a letter or digit. */
  private needsSpace = false;
  private pos: number;

  constructor(
    private readonly bytes: Uint8Array,
    start: number,
    private readonly end: number,
    private readonly loadAddress: number,
  ) {
    this.pos = start + LINE_HEADER_SIZE;
  }

  list(): string {
    while (this.pos < this.end && this.bytes[this.pos] !== END_OF_LINE) this.element();
    return this.text;
  }

  private byte(offset = 0): number {
    const at = this.pos + offset;
    if (at >= this.end) throw new Error('A line of the BASIC program is cut short');
    return this.bytes[at];
  }

  private word(offset: number): number {
    return this.byte(offset) | (this.byte(offset + 1) << 8);
  }

  private out(text: string): void {
    this.text += text;
  }

  /** A space, if the previous keyword, variable or number would run into what follows. */
  private separate(): void {
    if (this.needsSpace) this.out(' ');
  }

  private element(): void {
    const code = this.byte();
    if (code >= FIRST_KEYWORD) this.keywordOrRem(code);
    else if (code === STATEMENT_SEPARATOR) this.separator();
    else if (code < SMALL_NUMBER) this.variable(code);
    else if (code < FIRST_CHARACTER) this.number(code);
    else if (code === RSX) this.rsx();
    else this.character(code);
  }

  /** ':' is not listed before ELSE, nor before ', whose comment runs to the end of the line. */
  private separator(): void {
    const next = this.byte(1);
    if (next === COMMENT) {
      this.pos++;
      this.restOfLine();
    } else if (next === ELSE) {
      this.pos++;
      this.keyword(ELSE);
    } else {
      this.pos++;
      this.out(':');
      this.needsSpace = false;
    }
  }

  private keywordOrRem(code: number): void {
    if (code === REM) this.restOfLine();
    else this.keyword(code);
  }

  /** REM and ': the keyword, then the comment as it was typed. */
  private restOfLine(): void {
    this.keyword(this.byte());
    while (this.pos < this.end && this.bytes[this.pos] !== END_OF_LINE) {
      this.out(String.fromCharCode(this.bytes[this.pos++]));
    }
  }

  private keyword(code: number): void {
    this.pos++;
    const word = code === FUNCTION_PREFIX ? this.functionName() : KEYWORDS[code];
    const name = word ?? SYMBOLS[code];
    if (name === undefined) throw new Error(`Unknown BASIC token &${hex(code)}`);
    // Keywords and functions start with a letter, symbols do not.
    if (word !== undefined) this.separate();
    this.out(name);
    // FN is followed by the function's name: FNa(x).
    this.needsSpace = code !== FN && isWordCharacter(name.charCodeAt(name.length - 1));
  }

  private functionName(): string {
    const code = this.byte();
    this.pos++;
    const name = FUNCTIONS[code];
    if (name === undefined) throw new Error(`Unknown BASIC function &FF &${hex(code)}`);
    return name;
  }

  private variable(code: number): void {
    this.separate();
    this.pos += 1 + VARIABLE_OFFSET_SIZE;
    this.name();
    this.needsSpace = code >= VARIABLE_PLAIN;
    // 0x02 → %, 0x03 → $, 0x04 → !: the ROM computes the suffix as (type XOR &27) AND &FD.
    if (code < VARIABLE_PLAIN) this.out(String.fromCharCode((code ^ 0x27) & 0xfd));
  }

  /** A name whose last character has bit 7 set. */
  private name(): void {
    for (;;) {
      const code = this.byte();
      this.pos++;
      this.out(String.fromCharCode(code & CHARACTER_MASK));
      if (code & LAST_CHARACTER_BIT) return;
    }
  }

  private rsx(): void {
    this.out('|');
    this.needsSpace = true;
    const offset = this.byte(1);
    this.pos += 2;
    // With a 0 byte, the ROM lists the name; otherwise it goes on with the line as it is.
    if (offset === 0) this.name();
  }

  private number(code: number): void {
    this.separate();
    this.out(this.numberText(code));
    this.needsSpace = true;
  }

  private numberText(code: number): string {
    this.pos++;
    if (code === NUMBER_REAL) {
      // Its last byte must be in the line: a cut real would be read from the next line, or as NaN.
      this.byte(REAL_SIZE - 1);
      const value = decodeReal(this.bytes, this.pos);
      this.pos += REAL_SIZE;
      return formatReal(value);
    }
    if (code < NUMBER_8_BIT) return String(code - SMALL_NUMBER);
    if (code === NUMBER_8_BIT) {
      this.pos++;
      return String(this.byte(-1));
    }
    const value = this.word(0);
    this.pos += 2;
    switch (code) {
      case NUMBER_BINARY:
        return `&X${value.toString(2)}`;
      case NUMBER_HEX:
        return `&${hex(value)}`;
      case LINE_NUMBER:
        return String(value);
      case LINE_POINTER:
        return String(this.lineNumberAt(value));
      default:
        // 0x1A: a 16-bit integer, listed as BASIC prints an integer.
        return String(value >= 0x8000 ? value - 0x10000 : value);
    }
  }

  /** The number of the line a line pointer refers to. */
  private lineNumberAt(address: number): number {
    const at = address + POINTER_TO_LINE_NUMBER - this.loadAddress;
    if (at < 0 || at + 1 >= this.bytes.length) throw new Error('A GOTO points outside the BASIC program');
    return this.bytes[at] | (this.bytes[at + 1] << 8);
  }

  /** A character as typed: strings are listed up to their closing quote. */
  private character(code: number): void {
    if (isSuffix(code) || isWordCharacter(code)) this.separate();
    this.needsSpace = false;
    this.pos++;
    this.out(String.fromCharCode(code));
    if (code !== QUOTE) return;
    while (this.pos < this.end && this.bytes[this.pos] !== END_OF_LINE) {
      const next = this.bytes[this.pos++];
      this.out(String.fromCharCode(next));
      if (next === QUOTE) return;
    }
  }
}

function hex(value: number): string {
  return value.toString(16).toUpperCase();
}

/**
 * The listing of a tokenised program (the file's contents after its AMSDOS
 * header), one string per line as LIST shows it. loadAddress is where the
 * program sits in memory, for the line pointers left by a GOTO that has run.
 */
export function detokenize(program: Uint8Array, loadAddress = PROGRAM_START): string[] {
  const lines: string[] = [];
  let offset = 0;
  while (offset + 1 < program.length) {
    const length = program[offset] | (program[offset + 1] << 8);
    if (length === 0) break;
    if (length < LINE_HEADER_SIZE + 1 || offset + length > program.length) {
      throw new Error('Not a tokenised BASIC program: a line runs past the end of the file');
    }
    const number = program[offset + 2] | (program[offset + 3] << 8);
    const text = new LineLister(program, offset, offset + length, loadAddress).list();
    lines.push(`${number} ${text}`);
    offset += length;
  }
  return lines;
}
