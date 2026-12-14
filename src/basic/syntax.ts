/**
 * A syntax check of a Locomotive BASIC 1.1 listing, as the editor shows it
 * while the program is typed.
 *
 * The CPC itself checks almost nothing when a line is entered: it tokenises
 * the line and reports "Syntax error", "Type mismatch" or "Line does not
 * exist" once the line runs. This checker reads the listing the way the BASIC
 * 1.1 ROM of the CPC 6128 tokenises it and reports, before the program runs,
 * what the ROM would refuse. The syntax of each keyword is that of chapter 8
 * ("BASIC keywords") of the Amstrad CPC 6128 User Instructions; the doubtful
 * cases were settled by typing them on the emulated CPC 6128 and its real
 * ROM (tests/basic-syntax.test.ts keeps those checks).
 *
 * A false alarm is worse than a missed error: whatever the ROM may accept is
 * accepted here, and commands whose arguments are loose (ENT, SAVE, LIST…)
 * only have their expressions checked.
 */
import { AUTO_NUMBER_STEP, isAutoNumbered } from '../disk/amsdos';
import { FUNCTION_NAMES, KEYWORD_NAMES } from './detokenize';

export type Severity = 'error' | 'warning';

/** The messages of the checker, translated by the page (src/i18n). */
export const SYNTAX_MESSAGES = [
  'syntax.unknownCommand',
  'syntax.gluedKeyword',
  'syntax.notACommand',
  'syntax.unexpected',
  'syntax.unexpectedEnd',
  'syntax.expected',
  'syntax.operandMissing',
  'syntax.missingBracket',
  'syntax.extraBracket',
  'syntax.argsNone',
  'syntax.argsExact',
  'syntax.argsRange',
  'syntax.argsAtLeast',
  'syntax.numberExpected',
  'syntax.stringExpected',
  'syntax.variableExpected',
  'syntax.lineNumberExpected',
  'syntax.lineMissing',
  'syntax.lineNumberRange',
  'syntax.unnumberedLine',
  'syntax.duplicateLine',
  'syntax.nextWithoutFor',
  'syntax.forNotClosed',
  'syntax.wendWithoutWhile',
  'syntax.whileNotClosed',
] as const;

export type SyntaxMessage = (typeof SYNTAX_MESSAGES)[number];

export interface Diagnostic {
  /** The line of the listing (0 for its first line). */
  line: number;
  /** The BASIC line number of that line, as it will be stored (10, 20… for a listing without numbers). */
  number?: number | undefined;
  /** Where the problem starts in the line (0 for its first character), and its length (at least 1). */
  column: number;
  length: number;
  severity: Severity;
  message: SyntaxMessage;
  params: Readonly<Record<string, string | number>>;
}

/** Line numbers BASIC accepts: a line typed as 0 or above 65535 is not stored. */
const FIRST_LINE = 1;
const LAST_LINE = 65535;

type Kind = 'keyword' | 'name' | 'number' | 'string' | 'symbol' | 'rsx' | 'end';

interface Token {
  kind: Kind;
  /** Keywords, functions and names in capitals; symbols and numbers as typed. */
  text: string;
  start: number;
  end: number;
  /** An integer written in decimal: what GOTO and the like take as a line number. */
  lineNumber?: number | undefined;
}

/** The type of an expression: a number, a string, or not known (a variable typed by DEFSTR). */
type Type = 'n' | 's' | '?';

const isLetter = (c: string): boolean => (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z');
const isDigit = (c: string): boolean => c >= '0' && c <= '9';
/** The characters of a name after its first letter (the ROM keeps the dot, "a.b" is a variable). */
const isNameCharacter = (c: string): boolean => isLetter(c) || isDigit(c) || c === '.';
const SUFFIXES = '$%!';
// The ROM turns =< and => into <= and >=; >< is not an operator (PRINT 1><2 is a "Syntax error").
const TWO_CHARACTER_OPERATORS = new Set(['<>', '<=', '>=', '=<', '=>']);
const COMPARISON_CHARACTERS = '<>=';
/**
 * GO TO and GO SUB: the tokeniser of BASIC 1.1 stores GO, spaces, then the
 * whole word TO or SUB as GOTO and GOSUB ("GO TO20" and "GO 20" are a "Syntax
 * error", GO=5 a variable).
 */
const GO_TO_OR_SUB = / +(TO|SUB)(?![A-Za-z0-9.])/iy;

/**
 * The tokeniser of BASIC 1.1, as far as a syntax check needs it. A word is a
 * run of letters, digits and dots: it is a keyword only as a whole, so
 * "FORI=1TO3" is the variable FORI and "GOTO100" the variable GOTO100 (both a
 * "Syntax error" on the CPC). Only FN is read at the start of a word
 * ("FNf(3)" calls the function f).
 */
function lex(text: string, at: number): Token {
  let i = at;
  while (text[i] === ' ' || text[i] === '\t') i++;
  const start = i;
  if (i >= text.length) return { kind: 'end', text: '', start, end: start };
  const c = text[i];
  if (c === '"') {
    // A string runs to its closing quote, or to the end of the line (the ROM accepts it).
    const close = text.indexOf('"', i + 1);
    const end = close < 0 ? text.length : close + 1;
    return { kind: 'string', text: text.slice(start, end), start, end };
  }
  if (isDigit(c) || (c === '.' && isDigit(text[i + 1] ?? ''))) return number(text, start);
  if (c === '&') return ampersandNumber(text, start);
  if (isLetter(c)) return word(text, start);
  if (c === '?') return { kind: 'keyword', text: 'PRINT', start, end: start + 1 };
  if (c === '|') return { kind: 'rsx', text: c, start, end: start + 1 };
  if (COMPARISON_CHARACTERS.includes(c)) {
    // The ROM reads "< >" and "> =" as <> and >= (PRINT 1 < > 2 runs): spaces may part the pair.
    let second = i + 1;
    while (text[second] === ' ') second++;
    const pair = c + (text[second] ?? '');
    if (TWO_CHARACTER_OPERATORS.has(pair)) return { kind: 'symbol', text: pair, start, end: second + 1 };
  }
  return { kind: 'symbol', text: c, start, end: start + 1 };
}

/** 12, 1.5, .5, 1E3, 2.5E-2: "1E" alone is the number 1 then the variable E, as on the CPC. */
const NUMBER = /\d*(\.\d*)?([eE][+-]?\d+)?/y;

function number(text: string, start: number): Token {
  NUMBER.lastIndex = start;
  const match = NUMBER.exec(text) ?? [''];
  const digits = match[0];
  const end = start + digits.length;
  // Digits alone: what GOTO and the like take as a line number.
  const lineNumber = /[.eE]/.test(digits) ? undefined : Number(digits);
  return { kind: 'number', text: digits, start, end, lineNumber };
}

/** &FF, &HFF (hexadecimal) and &X101 (binary). */
const AMPERSAND_NUMBER = /&(?:[xX][01]+|[hH]?[0-9A-Fa-f]+)/y;

function ampersandNumber(text: string, start: number): Token {
  AMPERSAND_NUMBER.lastIndex = start;
  const match = AMPERSAND_NUMBER.exec(text);
  if (!match) return { kind: 'symbol', text: '&', start, end: start + 1 };
  return { kind: 'number', text: match[0], start, end: start + match[0].length };
}

function word(text: string, start: number): Token {
  let end = start + 1;
  while (end < text.length && isNameCharacter(text[end])) end++;
  const upper = text.slice(start, end).toUpperCase();
  if (upper.startsWith('FN') && upper.length > 2)
    return { kind: 'keyword', text: 'FN', start, end: start + 2 };
  if (upper === 'GO') {
    GO_TO_OR_SUB.lastIndex = end;
    const match = GO_TO_OR_SUB.exec(text);
    if (match) {
      const keyword = `GO${match[1].toUpperCase()}`;
      return { kind: 'keyword', text: keyword, start, end: end + match[0].length };
    }
  }
  const next = text[end] ?? '';
  if (next === '$' && isWord(`${upper}$`)) return { kind: 'keyword', text: `${upper}$`, start, end: end + 1 };
  if (isWord(upper)) return { kind: 'keyword', text: upper, start, end };
  if (SUFFIXES.includes(next) && next !== '')
    return { kind: 'name', text: upper + next, start, end: end + 1 };
  return { kind: 'name', text: upper, start, end };
}

const isWord = (upper: string): boolean => KEYWORD_NAMES.has(upper) || FUNCTION_NAMES.has(upper);

/**
 * The functions: their result, and the kind of each argument ('n' a number,
 * 's' a string, 'a' either, '#' a stream number written #n). The last kind
 * repeats for MAX and MIN. INSTR is checked apart: (start,)string,string.
 */
interface FunctionSpec {
  result: Type;
  kinds: string;
  min: number;
  max: number;
}

const fn = (result: Type, kinds: string, min = kinds.length, max = kinds.length): FunctionSpec => ({
  result,
  kinds,
  min,
  max,
});

const FUNCTIONS: Readonly<Record<string, FunctionSpec>> = {
  ...Object.fromEntries(
    'ABS,ATN,CINT,COS,CREAL,EXP,FIX,INKEY,INP,INT,JOY,LOG,LOG10,PEEK,REMAIN,SGN,SIN,SQ,SQR,TAN,UNT'
      .split(',')
      .map((name) => [name, fn('n', 'n')]),
  ),
  ...Object.fromEntries(
    'EOF,ERR,ERL,HIMEM,PI,TIME,XPOS,YPOS,DERR'.split(',').map((name) => [name, fn('n', '')]),
  ),
  ASC: fn('n', 's'),
  LEN: fn('n', 's'),
  VAL: fn('n', 's'),
  FRE: fn('n', 'a'),
  CHR$: fn('s', 'n'),
  SPACE$: fn('s', 'n'),
  STR$: fn('s', 'n'),
  LOWER$: fn('s', 's'),
  UPPER$: fn('s', 's'),
  INKEY$: fn('s', ''),
  RND: fn('n', 'n', 0, 1),
  BIN$: fn('s', 'nn', 1, 2),
  HEX$: fn('s', 'nn', 1, 2),
  DEC$: fn('s', 'ns'),
  LEFT$: fn('s', 'sn'),
  RIGHT$: fn('s', 'sn'),
  MID$: fn('s', 'snn', 2, 3),
  MAX: fn('n', 'n', 1, Infinity),
  MIN: fn('n', 'n', 1, Infinity),
  ROUND: fn('n', 'nn', 1, 2),
  STRING$: fn('s', 'na'),
  TEST: fn('n', 'nn'),
  TESTR: fn('n', 'nn'),
  // PRINT POS(0) is a "Syntax error" on the CPC: the stream needs its #.
  POS: fn('n', '#'),
  VPOS: fn('n', '#'),
  COPYCHR$: fn('s', '#'),
  INSTR: fn('n', 'nss', 2, 3),
};

/**
 * Commands whose arguments are a list of expressions: the kinds as for the
 * functions, an optional #stream first, and the arguments that may be left
 * empty when another one follows (MASK ,1, PEN ,1 and MOVE 1,2,,1 run; MASK ,
 * and MOVE 1,2,, are an "Operand missing", SOUND 1,200,,15 a "Syntax error").
 */
interface CommandSpec {
  kinds: string;
  min: number;
  max: number;
  stream?: boolean;
  /** The positions (0 for the first argument) of the arguments that may be empty before a comma. */
  empty?: readonly number[];
}

const cmd = (kinds: string, min: number, max = min, more: Partial<CommandSpec> = {}): CommandSpec => ({
  kinds,
  min,
  max,
  ...more,
});

const COMMANDS: Readonly<Record<string, CommandSpec>> = {
  ...Object.fromEntries(
    'CAT,CLOSEIN,CLOSEOUT,CONT,DEG,DI,EI,END,FRAME,NEW,RAD,RETURN,STOP,TROFF,TRON'
      .split(',')
      .map((name) => [name, cmd('', 0)]),
  ),
  ...Object.fromEntries(
    'ERROR,FILL,MEMORY,MODE,RELEASE,WIDTH,ZONE,EDIT'.split(',').map((name) => [name, cmd('n', 1)]),
  ),
  // x,y[,[ink][,ink mode]]: the ink may be left out before an ink mode (DRAW 1,2,,1).
  ...Object.fromEntries(
    'DRAW,DRAWR,MOVE,MOVER,PLOT,PLOTR'.split(',').map((name) => [name, cmd('n', 2, 4, { empty: [2] })]),
  ),
  ...Object.fromEntries('OPENIN,OPENOUT,MERGE'.split(',').map((name) => [name, cmd('s', 1)])),
  BORDER: cmd('n', 1, 2),
  CLG: cmd('n', 0, 1),
  CLS: cmd('', 0, 0, { stream: true }),
  TAG: cmd('', 0, 0, { stream: true }),
  TAGOFF: cmd('', 0, 0, { stream: true }),
  INK: cmd('n', 2, 3),
  LOCATE: cmd('n', 2, 2, { stream: true }),
  PAPER: cmd('n', 1, 1, { stream: true }),
  // BASIC 1.1: PEN [#stream,][ink][,background mode], at least one of them (PEN ,1 runs, PEN alone does not).
  PEN: cmd('n', 1, 2, { stream: true, empty: [0] }),
  OUT: cmd('n', 2),
  POKE: cmd('n', 2),
  WAIT: cmd('n', 2, 3),
  RANDOMIZE: cmd('n', 0, 1),
  SOUND: cmd('n', 2, 7),
  ORIGIN: cmd('n', 2, 6),
  LOAD: cmd('sn', 1, 2),
  CALL: cmd('na', 1, Infinity),
  // MASK and CURSOR alone, or with a comma and nothing after it, are an "Operand missing".
  MASK: cmd('n', 1, 2, { empty: [0] }),
  CURSOR: cmd('n', 1, 2, { empty: [0] }),
};

/** Words that only follow another keyword (THEN, TO…), and the operators. */
const NOT_COMMANDS = new Set([
  'THEN',
  'TO',
  'STEP',
  'USING',
  'SPC',
  'TAB',
  'SWAP',
  'FN',
  'AND',
  'OR',
  'XOR',
  'MOD',
  'NOT',
]);

/** Binary operators and their precedence (^ binds closest, then * /, \, MOD, + -, comparisons, AND, OR XOR). */
const OPERATORS: Readonly<Record<string, number>> = {
  XOR: 1,
  OR: 1,
  AND: 2,
  '=': 4,
  '<>': 4,
  '<': 4,
  '>': 4,
  '<=': 4,
  '=<': 4,
  '>=': 4,
  '=>': 4,
  '+': 5,
  '-': 5,
  MOD: 6,
  '\\': 7,
  '*': 8,
  '/': 8,
  '^': 9,
};
const NOT_PRECEDENCE = 3;
const COMPARISON = 4;
const UNARY_MINUS_PRECEDENCE = 9;

/** Thrown to stop at the first problem of a line, as the ROM stops at the first error. */
class Problem extends Error {
  constructor(
    readonly key: SyntaxMessage,
    readonly params: Record<string, string | number>,
    readonly start: number,
    readonly end: number,
  ) {
    super(key);
  }
}

/** What a line tells the checks that span the program. */
interface LineFacts {
  /** GOTO 100, THEN 100, RESTORE 100…: the line numbers it refers to. */
  targets: { number: number; start: number; end: number }[];
  /** FOR, NEXT, WHILE and WEND, in order. */
  loops: { kind: 'FOR' | 'NEXT' | 'WHILE' | 'WEND'; names: string[]; start: number; end: number }[];
}

/** Checks the statements of one line (after its line number). */
class LineChecker {
  private pos: number;
  private lastEnd: number;
  private sawIf = false;
  readonly facts: LineFacts = { targets: [], loops: [] };

  constructor(
    private readonly text: string,
    start: number,
    private readonly defstr: boolean,
  ) {
    this.pos = start;
    this.lastEnd = start;
  }

  /** The first problem of the line, if any. */
  check(): Problem | undefined {
    try {
      this.statements();
      return undefined;
    } catch (problem) {
      if (problem instanceof Problem) return problem;
      throw problem;
    }
  }

  // ---- tokens ----

  /** The token at pos, kept: the parser looks at the same token several times. */
  private peeked: Token | undefined;
  private peekedAt = -1;

  private peek(): Token {
    if (this.peekedAt !== this.pos || !this.peeked) {
      this.peeked = lex(this.text, this.pos);
      this.peekedAt = this.pos;
    }
    return this.peeked;
  }

  private next(): Token {
    const token = this.peek();
    this.pos = token.end;
    this.lastEnd = token.end;
    return token;
  }

  private isSymbol(text: string, token = this.peek()): boolean {
    return token.kind === 'symbol' && token.text === text;
  }

  private isKeyword(text: string, token = this.peek()): boolean {
    return token.kind === 'keyword' && token.text === text;
  }

  private accept(symbol: string): boolean {
    if (!this.isSymbol(symbol)) return false;
    this.next();
    return true;
  }

  private expectSymbol(symbol: string): void {
    if (this.accept(symbol)) return;
    if (symbol === ')' || symbol === ']') this.fail('syntax.missingBracket', {}, this.peek());
    this.fail('syntax.expected', { text: symbol }, this.peek());
  }

  private expectKeyword(...words: string[]): string {
    const token = this.peek();
    if (token.kind === 'keyword' && words.includes(token.text)) {
      this.next();
      return token.text;
    }
    return this.fail('syntax.expected', { text: words.join(' / ') }, token);
  }

  /** The end of a statement: the end of the line, ':', ELSE or a ' comment. */
  private atStatementEnd(token = this.peek()): boolean {
    return (
      token.kind === 'end' ||
      this.isSymbol(':', token) ||
      this.isSymbol("'", token) ||
      this.isKeyword('ELSE', token)
    );
  }

  private fail(message: SyntaxMessage, params: Record<string, string | number>, token: Token): never {
    throw new Problem(message, params, token.start, Math.max(token.end, token.start + 1));
  }

  /** The token is not what the statement can take here. */
  private unexpected(token = this.peek()): never {
    if (token.kind === 'end') this.fail('syntax.unexpectedEnd', {}, token);
    if (this.isSymbol(')', token) || this.isSymbol(']', token)) this.fail('syntax.extraBracket', {}, token);
    const glued = token.kind === 'name' ? gluedKeyword(token.text) : undefined;
    if (glued) this.fail('syntax.gluedKeyword', { name: token.text, keyword: glued }, token);
    return this.fail('syntax.unexpected', { text: this.text.slice(token.start, token.end) }, token);
  }

  // ---- statements ----

  private statements(): void {
    for (;;) {
      this.statement();
      for (;;) {
        const token = this.peek();
        if (token.kind === 'end' || this.isSymbol("'", token)) return;
        if (this.isSymbol(':', token)) {
          this.next();
          break;
        }
        if (!this.isKeyword('ELSE', token)) this.unexpected(token);
        // The ROM stores ELSE after a ':' of its own: with no IF before it, the rest of the
        // line is skipped like a comment ("PRINT 1:ELSE garbage" runs).
        if (!this.sawIf) return;
        // ELSE line, or ELSE then statements.
        this.next();
        if (this.peek().kind !== 'number') break;
        this.lineReference();
      }
    }
  }

  private statement(): void {
    const token = this.peek();
    if (this.atStatementEnd(token)) return;
    if (token.kind === 'name') {
      this.assignment();
      return;
    }
    if (token.kind === 'rsx') {
      // |NAME and its arguments: the ROM hands them to whatever ROM defines the command.
      this.rawToStatementEnd();
      return;
    }
    if (token.kind !== 'keyword') this.unexpected(token);
    this.next();
    this.command(token);
  }

  private command(token: Token): void {
    const name = token.text;
    const spec = COMMANDS[name] as CommandSpec | undefined;
    if (spec) {
      this.argumentList(name, spec, token);
      return;
    }
    const handler = LineChecker.HANDLERS[name] as ((self: LineChecker, token: Token) => void) | undefined;
    if (handler) {
      handler(this, token);
      return;
    }
    if (name in FUNCTIONS || NOT_COMMANDS.has(name)) this.fail('syntax.notACommand', { name }, token);
    this.fail('syntax.unexpected', { text: name }, token);
  }

  /** The commands with a syntax of their own (chapter 8 of the CPC 6128 User Instructions). */
  private static readonly HANDLERS: Readonly<Record<string, (self: LineChecker, token: Token) => void>> = {
    REM: (self) => {
      self.pos = self.text.length;
    },
    DATA: (self) => {
      self.rawToStatementEnd();
    },
    LET: (self) => {
      self.assignment();
    },
    PRINT: (self) => {
      self.print();
    },
    WRITE: (self) => {
      self.write();
    },
    INPUT: (self) => {
      self.input(false);
    },
    LINE: (self) => {
      self.expectKeyword('INPUT');
      self.input(true);
    },
    IF: (self) => {
      self.ifThen();
    },
    FOR: (self, token) => {
      self.forLoop(token);
    },
    NEXT: (self, token) => {
      self.nextLoop(token);
    },
    WHILE: (self, token) => {
      self.numeric();
      self.facts.loops.push({ kind: 'WHILE', names: [], start: token.start, end: token.end });
      self.statementEnd();
    },
    WEND: (self, token) => {
      self.facts.loops.push({ kind: 'WEND', names: [], start: token.start, end: token.end });
      self.statementEnd();
    },
    GOTO: (self) => {
      self.lineReference();
    },
    GOSUB: (self) => {
      self.lineReference();
    },
    RESTORE: (self) => {
      if (!self.atStatementEnd()) self.lineReference();
      self.statementEnd();
    },
    RESUME: (self) => {
      if (self.isKeyword('NEXT')) self.next();
      else if (!self.atStatementEnd()) self.lineReference();
      self.statementEnd();
    },
    RUN: (self) => {
      self.run();
    },
    ON: (self) => {
      self.on();
    },
    AFTER: (self) => {
      self.timer();
    },
    EVERY: (self) => {
      self.timer();
    },
    DIM: (self) => {
      self.dim();
    },
    ERASE: (self) => {
      self.list(() => self.variableName());
    },
    READ: (self) => {
      self.list(() => self.variable());
    },
    DEF: (self) => {
      self.defFn();
    },
    DEFINT: (self) => {
      self.letterRanges();
    },
    DEFREAL: (self) => {
      self.letterRanges();
    },
    DEFSTR: (self) => {
      self.letterRanges();
    },
    MID$: (self) => {
      self.midAssignment();
    },
    KEY: (self, token) => {
      if (self.isKeyword('DEF')) {
        self.next();
        self.argumentList('KEY DEF', cmd('n', 2, 5), token);
      } else self.argumentList('KEY', cmd('ns', 2), token);
    },
    SYMBOL: (self, token) => {
      if (self.isKeyword('AFTER')) {
        self.next();
        self.argumentList('SYMBOL AFTER', cmd('n', 1), token);
      } else self.argumentList('SYMBOL', cmd('n', 1, 9), token);
    },
    SPEED: (self, token) => {
      const what = self.expectKeyword('INK', 'KEY', 'WRITE');
      self.argumentList(`SPEED ${what}`, what === 'WRITE' ? cmd('n', 1) : cmd('n', 2), token);
    },
    GRAPHICS: (self, token) => {
      const what = self.expectKeyword('PEN', 'PAPER');
      // GRAPHICS PEN [ink][,background mode]: GRAPHICS PEN ,1 runs.
      self.argumentList(
        `GRAPHICS ${what}`,
        what === 'PEN' ? cmd('n', 1, 2, { empty: [0] }) : cmd('n', 1),
        token,
      );
    },
    WINDOW: (self, token) => {
      if (self.isKeyword('SWAP')) {
        self.next();
        self.argumentList('WINDOW SWAP', cmd('n', 1, 2), token);
      } else self.argumentList('WINDOW', cmd('n', 4, 4, { stream: true }), token);
    },
    CLEAR: (self) => {
      if (self.isKeyword('INPUT')) self.next();
      self.statementEnd();
    },
    CHAIN: (self) => {
      // CHAIN [MERGE] "NAME"[,line][,DELETE range]: what follows the name is left to the ROM.
      if (self.isKeyword('MERGE')) self.next();
      self.stringExpression();
      if (self.accept(',')) self.rawToStatementEnd();
      self.statementEnd();
    },
    SAVE: (self) => {
      // SAVE"NAME",A / ,P / ,B,start,length[,entry]: the letters are read as names.
      self.stringExpression();
      if (self.accept(',')) self.loose();
      self.statementEnd();
    },
    LIST: (self) => {
      self.lineRange(true);
    },
    DELETE: (self) => {
      self.lineRange(false);
    },
    AUTO: (self) => {
      self.loose();
    },
    RENUM: (self) => {
      self.loose();
    },
    // ENT and ENV: numbers in groups, some written =value (ENV 1,=11,0).
    ENT: (self) => {
      self.loose();
    },
    ENV: (self) => {
      self.loose();
    },
  };

  /** name = expression, the variable possibly an array element. */
  private assignment(): void {
    const target = this.peek();
    if (target.kind !== 'name') this.fail('syntax.variableExpected', {}, target);
    const type = this.variable();
    if (!this.isSymbol('=')) {
      // PRIMT "HELLO", or PRINTA: a name where a command was expected.
      const glued = gluedKeyword(target.text);
      if (glued) this.fail('syntax.gluedKeyword', { name: target.text, keyword: glued }, target);
      this.fail('syntax.unknownCommand', { name: target.text }, target);
    }
    this.next();
    try {
      this.expressionOf(type);
      this.statementEnd();
    } catch (problem) {
      // FORI=1 TO 3 is an assignment to FORI that fails at TO: the name is what to fix.
      const glued = ['FOR', 'IF'].find(
        (word) => target.text.length > word.length && target.text.startsWith(word),
      );
      const at = problem instanceof Problem ? this.text.slice(problem.start, problem.end).toUpperCase() : '';
      const missed = (glued === 'FOR' && at.startsWith('TO')) || (glued === 'IF' && /^(THEN|GOTO)/.test(at));
      if (glued && missed) this.fail('syntax.gluedKeyword', { name: target.text, keyword: glued }, target);
      throw problem;
    }
  }

  /** After a complete statement, only its end may follow. */
  private statementEnd(): void {
    if (!this.atStatementEnd()) this.unexpected();
  }

  /** A list of expressions, each of the kind the command takes. */
  private argumentList(name: string, spec: CommandSpec, at: Token): void {
    let count = 0;
    if (spec.stream && this.isSymbol('#')) {
      this.next();
      this.numeric();
      if (!this.accept(',')) {
        this.argumentCount(name, spec, 0, at);
        this.statementEnd();
        return;
      }
    }
    if (!this.atStatementEnd()) {
      do {
        if (spec.empty?.includes(count) && this.isSymbol(',')) {
          count++;
          continue;
        }
        // One too many is still read, so that the message counts the arguments.
        this.argument(count < spec.max ? kindAt(spec.kinds, count) : 'a');
        count++;
      } while (this.accept(','));
    }
    this.argumentCount(name, spec, count, at);
    this.statementEnd();
  }

  private argumentCount(name: string, spec: { min: number; max: number }, count: number, at: Token): void {
    if (count >= spec.min && count <= spec.max) return;
    const token = { ...at, end: this.lastEnd };
    if (spec.max === 0) this.fail('syntax.argsNone', { name }, token);
    if (spec.max === Infinity) this.fail('syntax.argsAtLeast', { name, min: spec.min }, token);
    if (spec.min === spec.max) this.fail('syntax.argsExact', { name, count: spec.min }, token);
    this.fail('syntax.argsRange', { name, min: spec.min, max: spec.max }, token);
  }

  private argument(kind: string): void {
    if (kind === 's') this.stringExpression();
    else if (kind === 'n') this.numeric();
    else if (kind === '#') {
      this.expectSymbol('#');
      this.numeric();
    } else this.expression();
  }

  /** Expressions and separators, for commands whose arguments are loose: LIST 10-50, ENV 1,=11,0… */
  private loose(): void {
    while (!this.atStatementEnd()) {
      const token = this.peek();
      if (token.kind === 'symbol' && ',;-=#'.includes(token.text)) this.next();
      else this.expression();
    }
  }

  /** The rest of the statement as typed (DATA, |RSX): up to a ':' outside quotes. */
  private rawToStatementEnd(): void {
    let i = this.pos;
    let quoted = false;
    while (i < this.text.length && (quoted || this.text[i] !== ':')) {
      if (this.text[i] === '"') quoted = !quoted;
      i++;
    }
    this.pos = i;
  }

  /** LIST and DELETE: [from][-[to]], and LIST's [,#stream] (LIST #8 runs without the range and its comma). */
  private lineRange(stream: boolean): void {
    const streamOnly = stream && this.isSymbol('#');
    if (!streamOnly) {
      if (this.peek().lineNumber !== undefined) this.next();
      if (this.accept('-') && this.peek().lineNumber !== undefined) this.next();
    }
    if (streamOnly || (stream && this.accept(','))) {
      this.expectSymbol('#');
      this.numeric();
    }
    this.statementEnd();
  }

  private list(item: () => void): void {
    do item();
    while (this.accept(','));
    this.statementEnd();
  }

  private print(): void {
    if (this.accept('#')) {
      this.numeric();
      if (!this.accept(',')) {
        this.statementEnd();
        return;
      }
    }
    // Items follow each other with or without ; and , (PRINT a b and PRINT SPC(3)"x" are accepted).
    while (!this.atStatementEnd()) {
      if (this.accept(';') || this.accept(',')) continue;
      const token = this.peek();
      if (this.isKeyword('SPC', token) || this.isKeyword('TAB', token)) {
        this.next();
        this.expectSymbol('(');
        this.numeric();
        this.expectSymbol(')');
      } else if (this.isKeyword('USING', token)) {
        this.next();
        this.stringExpression();
        if (!this.accept(';')) this.expectSymbol(',');
      } else this.expression();
    }
  }

  private write(): void {
    if (this.accept('#')) {
      this.numeric();
      if (!this.accept(',')) {
        this.statementEnd();
        return;
      }
    }
    while (!this.atStatementEnd()) {
      this.expression();
      if (!this.accept(',') && !this.accept(';')) break;
    }
    this.statementEnd();
  }

  /** INPUT [#s,][;]["prompt"(;|,)]variables, and LINE INPUT with a single string variable. */
  private input(line: boolean): void {
    if (this.accept('#')) {
      this.numeric();
      this.expectSymbol(',');
    }
    this.accept(';');
    if (this.peek().kind === 'string') {
      this.next();
      if (!this.accept(';')) this.expectSymbol(',');
    }
    if (line) {
      const start = this.peek();
      if (this.variable() === 'n') this.fail('syntax.stringExpected', {}, { ...start, end: this.lastEnd });
      this.statementEnd();
    } else this.list(() => this.variable());
  }

  private ifThen(): void {
    this.sawIf = true;
    this.expression();
    const word = this.expectKeyword('THEN', 'GOTO');
    if (word === 'GOTO' || this.peek().kind === 'number') {
      // THEN 100 is THEN GOTO 100.
      this.lineReference();
      return;
    }
    this.statement();
  }

  private forLoop(token: Token): void {
    const variable = this.peek();
    if (variable.kind !== 'name') this.fail('syntax.variableExpected', {}, variable);
    this.next();
    // FOR a$=… is a "Type mismatch": the counter is a number.
    if (this.nameType(variable.text) === 's') this.fail('syntax.numberExpected', {}, variable);
    this.expectSymbol('=');
    this.numeric();
    this.expectKeyword('TO');
    this.numeric();
    if (this.isKeyword('STEP')) {
      this.next();
      this.numeric();
    }
    this.facts.loops.push({
      kind: 'FOR',
      names: [baseName(variable.text)],
      start: token.start,
      end: variable.end,
    });
    this.statementEnd();
  }

  private nextLoop(token: Token): void {
    const names: string[] = [];
    if (!this.atStatementEnd()) {
      do {
        const variable = this.peek();
        if (variable.kind !== 'name') this.fail('syntax.variableExpected', {}, variable);
        this.next();
        names.push(baseName(variable.text));
      } while (this.accept(','));
    }
    this.facts.loops.push({ kind: 'NEXT', names, start: token.start, end: this.lastEnd });
    this.statementEnd();
  }

  private run(): void {
    if (this.atStatementEnd()) return;
    if (this.peek().kind === 'number') this.lineReference();
    else {
      // RUN"NAME": a program from the disc.
      this.stringExpression();
      if (this.accept(',')) this.loose();
    }
    this.statementEnd();
  }

  /** ON n GOTO/GOSUB lines, ON BREAK GOSUB/CONT/STOP, ON ERROR GOTO line, ON SQ(n) GOSUB line. */
  private on(): void {
    const token = this.peek();
    if (token.kind === 'name' && token.text === 'BREAK') {
      this.next();
      if (this.expectKeyword('GOSUB', 'CONT', 'STOP') === 'GOSUB') this.lineReference();
    } else if (this.isKeyword('ERROR', token)) {
      this.next();
      this.expectKeyword('GOTO');
      // ON ERROR GOTO 0 turns error trapping off: 0 is not a line.
      if (this.peek().lineNumber === 0) this.next();
      else this.lineReference();
    } else if (this.isKeyword('SQ', token)) {
      this.next();
      this.expectSymbol('(');
      this.numeric();
      this.expectSymbol(')');
      this.expectKeyword('GOSUB');
      this.lineReference();
    } else {
      this.numeric();
      this.expectKeyword('GOTO', 'GOSUB');
      do this.lineReference();
      while (this.accept(','));
    }
    this.statementEnd();
  }

  /** AFTER/EVERY delay[,timer] GOSUB line. */
  private timer(): void {
    this.numeric();
    if (this.accept(',')) this.numeric();
    this.expectKeyword('GOSUB');
    this.lineReference();
    this.statementEnd();
  }

  private dim(): void {
    this.list(() => {
      this.variableName();
      if (!this.isSymbol('(') && !this.isSymbol('['))
        this.fail('syntax.expected', { text: '(' }, this.peek());
      this.indices();
    });
  }

  /** DEF FNname[(parameters)]=expression. */
  private defFn(): void {
    this.expectKeyword('FN');
    const name = this.peek();
    this.variableName();
    if (this.accept('(')) {
      do this.variableName();
      while (this.accept(','));
      this.expectSymbol(')');
    }
    this.expectSymbol('=');
    this.expressionOf(this.nameType(name.text));
    this.statementEnd();
  }

  /** DEFINT a-c,x: letters and ranges of letters. */
  private letterRanges(): void {
    do {
      this.letter();
      if (this.accept('-')) this.letter();
    } while (this.accept(','));
    this.statementEnd();
  }

  private letter(): void {
    const token = this.peek();
    if (token.kind !== 'name' || !/^[A-Z]$/.test(token.text))
      this.fail('syntax.expected', { text: 'a-z' }, token);
    this.next();
  }

  /** MID$(a$,start[,length])=string. */
  private midAssignment(): void {
    this.expectSymbol('(');
    const start = this.peek();
    if (this.variable() === 'n') this.fail('syntax.stringExpected', {}, { ...start, end: this.lastEnd });
    this.expectSymbol(',');
    this.numeric();
    if (this.accept(',')) this.numeric();
    this.expectSymbol(')');
    this.expectSymbol('=');
    this.stringExpression();
    this.statementEnd();
  }

  /** A line number written as digits: GOTO a is a "Syntax error" on the CPC. */
  private lineReference(): void {
    const token = this.peek();
    if (token.lineNumber === undefined) this.fail('syntax.lineNumberExpected', {}, token);
    this.next();
    this.facts.targets.push({ number: token.lineNumber, start: token.start, end: token.end });
  }

  // ---- variables ----

  private variableName(): Token {
    const token = this.peek();
    if (token.kind !== 'name') this.fail('syntax.variableExpected', {}, token);
    this.next();
    return token;
  }

  /** A variable or an array element: name, name(i,j) or name[i]. */
  private variable(): Type {
    const token = this.variableName();
    if (this.isSymbol('(') || this.isSymbol('[')) this.indices();
    return this.nameType(token.text);
  }

  private indices(): void {
    this.next();
    do this.numeric();
    while (this.accept(','));
    // The ROM takes ( and [ alike and does not match them.
    if (!this.accept(')') && !this.accept(']')) this.fail('syntax.missingBracket', {}, this.peek());
  }

  /** a$ is a string, a% and a! numbers; a plain name is a number unless the program uses DEFSTR. */
  private nameType(name: string): Type {
    if (name.endsWith('$')) return 's';
    if (name.endsWith('%') || name.endsWith('!')) return 'n';
    return this.defstr ? '?' : 'n';
  }

  // ---- expressions ----

  private numeric(): void {
    this.expressionOf('n');
  }

  private stringExpression(): void {
    this.expressionOf('s');
  }

  /** An expression of the given type: "Type mismatch" otherwise (MODE "1", a$=5). */
  private expressionOf(type: Type): void {
    const start = this.peek();
    const found = this.expression();
    this.wantType(found, type, start);
  }

  private wantType(found: Type, wanted: Type, start: Token): void {
    if (found === '?' || wanted === '?' || found === wanted) return;
    const where = { ...start, end: Math.max(this.lastEnd, start.end) };
    this.fail(wanted === 'n' ? 'syntax.numberExpected' : 'syntax.stringExpected', {}, where);
  }

  private expression(minPrecedence = 0): Type {
    const start = this.peek();
    let type = this.operand();
    for (;;) {
      const token = this.peek();
      const precedence =
        token.kind === 'symbol' || token.kind === 'keyword' ? OPERATORS[token.text] : undefined;
      if (precedence === undefined || precedence < minPrecedence) return type;
      this.next();
      if (this.atStatementEnd() || this.isSymbol(',') || this.isSymbol(')')) {
        this.fail('syntax.operandMissing', {}, token);
      }
      const rightStart = this.peek();
      const right = this.expression(precedence + 1);
      type = this.combine(token.text, type, right, start, rightStart);
    }
  }

  /** The type of a op b: + joins strings, comparisons give a number, the rest take numbers. */
  private combine(op: string, left: Type, right: Type, leftStart: Token, rightStart: Token): Type {
    const numbersOnly = OPERATORS[op] !== COMPARISON && op !== '+';
    if (numbersOnly) {
      if (left === 's') this.fail('syntax.numberExpected', {}, { ...leftStart, end: rightStart.start });
      if (right === 's') this.fail('syntax.numberExpected', {}, { ...rightStart, end: this.lastEnd });
      return 'n';
    }
    if ((left === 's' && right === 'n') || (left === 'n' && right === 's')) {
      this.fail(
        left === 's' ? 'syntax.stringExpected' : 'syntax.numberExpected',
        {},
        {
          ...rightStart,
          end: this.lastEnd,
        },
      );
    }
    if (OPERATORS[op] === COMPARISON) return 'n';
    return left === '?' ? right : left;
  }

  private operand(): Type {
    const token = this.peek();
    if (this.isSymbol('-', token) || this.isSymbol('+', token) || this.isKeyword('NOT', token)) {
      this.next();
      const start = this.peek();
      const type = this.expression(token.text === 'NOT' ? NOT_PRECEDENCE : UNARY_MINUS_PRECEDENCE);
      this.wantType(type, 'n', start);
      return 'n';
    }
    return this.primary();
  }

  private primary(): Type {
    const token = this.peek();
    switch (token.kind) {
      case 'number':
        this.next();
        return 'n';
      case 'string':
        this.next();
        return 's';
      case 'name':
        return this.variable();
      case 'end':
        return this.fail('syntax.operandMissing', {}, token);
      case 'symbol':
        if (token.text === '(') {
          this.next();
          const type = this.expression();
          this.expectSymbol(')');
          return type;
        }
        if (token.text === '@') {
          // @a: the address of a variable.
          this.next();
          this.variable();
          return 'n';
        }
        if (token.text === ':' || token.text === ',' || token.text === ';') {
          return this.fail('syntax.operandMissing', {}, token);
        }
        return this.unexpected(token);
      case 'keyword':
        return this.keywordOperand(token);
      default:
        return this.unexpected(token);
    }
  }

  private keywordOperand(token: Token): Type {
    if (token.text === 'FN') {
      this.next();
      const name = this.variableName();
      if (this.isSymbol('(')) this.call('FN', fn('?', 'a', 0, Infinity), token);
      return this.nameType(name.text);
    }
    const spec = FUNCTIONS[token.text] as FunctionSpec | undefined;
    if (!spec) return this.unexpected(token);
    this.next();
    if (spec.max === 0) return spec.result;
    if (spec.min === 0 && !this.isSymbol('(')) return spec.result;
    this.call(token.text, spec, token);
    return spec.result;
  }

  /** (arguments) of a function. */
  private call(name: string, spec: FunctionSpec, at: Token): void {
    this.expectSymbol('(');
    const types: { type: Type; start: Token; end: number }[] = [];
    if (!this.isSymbol(')')) {
      do {
        const start = this.peek();
        if (spec.kinds[types.length] === '#' || spec.kinds === '#') {
          this.expectSymbol('#');
          this.numeric();
          types.push({ type: 'n', start, end: this.lastEnd });
        } else types.push({ type: this.expression(), start, end: this.lastEnd });
      } while (this.accept(','));
    }
    this.expectSymbol(')');
    this.argumentCount(name, spec, types.length, at);
    // INSTR(start,a$,b$) or INSTR(a$,b$).
    const kinds = name === 'INSTR' && types.length === 2 ? 'ss' : spec.kinds;
    types.forEach(({ type, start, end }, i) => {
      const kind = kindAt(kinds, i);
      if (kind === 'n' || kind === 's') this.wantTypeAt(type, kind, start, end);
    });
  }

  private wantTypeAt(found: Type, wanted: Type, start: Token, end: number): void {
    if (found === '?' || found === wanted) return;
    this.fail(wanted === 'n' ? 'syntax.numberExpected' : 'syntax.stringExpected', {}, { ...start, end });
  }
}

/** The kind of argument i: the last kind repeats (MAX, CALL). */
function kindAt(kinds: string, i: number): string {
  return kinds[Math.min(i, kinds.length - 1)] ?? 'a';
}

/** A loop variable without its type suffix: NEXT i closes FOR i%. */
function baseName(name: string): string {
  return SUFFIXES.includes(name.slice(-1)) ? name.slice(0, -1) : name;
}

/** The command a name starts with, when a missing space glued them: PRINTA, FORI, GOTO100. */
function gluedKeyword(name: string): string | undefined {
  let best: string | undefined;
  for (const keyword of GLUABLE) {
    if (name.length <= keyword.length || !name.startsWith(keyword)) continue;
    // A short keyword is only a likely culprit before digits: TO10, but not ONE.
    if (keyword.length < MIN_GLUED_LENGTH && !isDigit(name[keyword.length])) continue;
    if (!best || keyword.length > best.length) best = keyword;
  }
  return best;
}

const OPERATOR_WORDS = new Set(['AND', 'OR', 'XOR', 'MOD', 'NOT', 'FN']);
/** The keywords a missing space may glue to what follows. */
const GLUABLE = [...KEYWORD_NAMES].filter(
  (keyword) => !OPERATOR_WORDS.has(keyword) && !keyword.endsWith('$'),
);
const MIN_GLUED_LENGTH = 3;

interface CheckedLine {
  line: number;
  number?: number | undefined;
  text: string;
  facts: LineFacts;
}

/**
 * Checks a listing as the editor holds it: lines with numbers, or none at all
 * (the editor then numbers them 10, 20, 30… as src/disk/amsdos.ts basicSource
 * does). Blank lines are left out, as when the listing is saved.
 */
export function checkListing(listing: string): Diagnostic[] {
  const rows = listing.split('\n').map((row) => row.replace(/\r$/, ''));
  const autoNumbered = isAutoNumbered(rows);
  const defstr = /\bDEFSTR\b/i.test(listing);
  const diagnostics: Diagnostic[] = [];
  const lines: CheckedLine[] = [];
  let auto = 0;
  rows.forEach((text, line) => {
    if (text.trim() === '') return;
    const report = (problem: Omit<Diagnostic, 'line' | 'number'>, number?: number): void => {
      diagnostics.push({ line, number, ...problem });
    };
    let number: number | undefined;
    let start = 0;
    const match = /^\s*(\d+)\s?/.exec(text);
    if (autoNumbered) number = ++auto * AUTO_NUMBER_STEP;
    else if (match) {
      number = Number(match[1]);
      start = match[0].length;
      if (number < FIRST_LINE || number > LAST_LINE) {
        const at = match[0].indexOf(match[1]);
        report({
          column: at,
          length: match[1].length,
          severity: 'error',
          message: 'syntax.lineNumberRange',
          params: { number: match[1] },
        });
        number = undefined;
      }
    } else {
      // Loading an ASCII file stops at a line without a number: "Direct command found".
      const at = text.length - text.trimStart().length;
      report({
        column: at,
        length: text.trim().length,
        severity: 'error',
        message: 'syntax.unnumberedLine',
        params: {},
      });
    }
    const checker = new LineChecker(text, start, defstr);
    const problem = checker.check();
    if (problem) {
      report(
        {
          column: problem.start,
          length: problem.end - problem.start,
          severity: 'error',
          message: problem.key,
          params: problem.params,
        },
        number,
      );
    }
    lines.push({ line, number, text, facts: checker.facts });
  });
  programChecks(lines, diagnostics);
  return diagnostics.sort((a, b) => a.line - b.line || a.column - b.column);
}

/** Checks that span lines: duplicates, line references, FOR/NEXT and WHILE/WEND. */
function programChecks(lines: CheckedLine[], diagnostics: Diagnostic[]): void {
  const numbered = lines.filter((entry) => entry.number !== undefined);
  const byNumber = new Map<number, CheckedLine>();
  for (const entry of numbered) {
    const number = entry.number ?? 0;
    const earlier = byNumber.get(number);
    if (earlier) {
      // The later line replaces the earlier one when the program is loaded.
      const at = entry.text.indexOf(String(number));
      diagnostics.push({
        line: entry.line,
        number,
        column: Math.max(at, 0),
        length: String(number).length,
        severity: 'warning',
        message: 'syntax.duplicateLine',
        params: { number, other: earlier.line + 1 },
      });
    }
    byNumber.set(number, entry);
  }
  for (const entry of lines) {
    for (const target of entry.facts.targets) {
      if (byNumber.has(target.number)) continue;
      diagnostics.push({
        line: entry.line,
        number: entry.number,
        column: target.start,
        length: target.end - target.start,
        severity: 'error',
        message: 'syntax.lineMissing',
        params: { target: target.number },
      });
    }
  }
  loopChecks(
    [...numbered].sort((a, b) => (a.number ?? 0) - (b.number ?? 0)),
    diagnostics,
  );
}

/**
 * FOR without NEXT and the like. BASIC matches them as the program runs, so
 * these are warnings, and loose ones: a FOR counts as closed by any later NEXT
 * that names its variable or none; a NEXT is reported only with no FOR of its
 * variable before it, in the order of the line numbers.
 */
function loopChecks(lines: CheckedLine[], diagnostics: Diagnostic[]): void {
  const events = lines.flatMap((entry) => entry.facts.loops.map((loop) => ({ entry, loop })));
  const warn = (
    { entry, loop }: (typeof events)[number],
    message: SyntaxMessage,
    params: Record<string, string> = {},
  ): void => {
    diagnostics.push({
      line: entry.line,
      number: entry.number,
      column: loop.start,
      length: loop.end - loop.start,
      severity: 'warning',
      message,
      params,
    });
  };
  // From the end: is there a NEXT (bare, or naming the variable) or a WEND further on?
  const namesAfter = new Set<string>();
  let bareNextAfter = false;
  let wendAfter = false;
  for (const event of [...events].reverse()) {
    const { kind, names } = event.loop;
    if (kind === 'FOR' && !bareNextAfter && !namesAfter.has(names[0])) {
      warn(event, 'syntax.forNotClosed', { name: names[0] });
    } else if (kind === 'WHILE' && !wendAfter) warn(event, 'syntax.whileNotClosed');
    else if (kind === 'NEXT') {
      names.forEach((name) => namesAfter.add(name));
      bareNextAfter ||= names.length === 0;
    } else if (kind === 'WEND') wendAfter = true;
  }
  // From the start: was there a FOR of that variable, or a WHILE, before?
  const forNames = new Set<string>();
  let whiles = 0;
  for (const event of events) {
    const { kind, names } = event.loop;
    if (kind === 'FOR') forNames.add(names[0]);
    else if (kind === 'WHILE') whiles++;
    else if (kind === 'NEXT' && (forNames.size === 0 || names.some((name) => !forNames.has(name)))) {
      warn(event, 'syntax.nextWithoutFor');
    } else if (kind === 'WEND' && whiles === 0) warn(event, 'syntax.wendWithoutWhile');
  }
}
