/**
 * Z80 assembler. The instruction table is derived from the disassembler, so
 * the two always agree: every opcode is decoded once with placeholder
 * operands, and its text becomes a pattern such as "LD (IX+d),n".
 *
 * Syntax: one statement per line, "label:" (".local:" belongs to the last
 * global label), ";" comments, numbers as 12, &0C, #0C, $0C, 0x0C, 0Ch, %1100,
 * 'c' or "c" (ASCII only: the CPC's character set differs above &7F; no escapes,
 * as in Maxam, except '\'' for a quote); "$" is the current address. DB strings
 * take single or double quotes. Directives: ORG, EQU (or =), DB/DEFB/DM,
 * DW/DEFW, DS/DEFS, ALIGN, INCBIN, INCLUDE, IF/ELSE/ENDIF, REPT/ENDR, ASSERT.
 */
import { disassemble } from './disasm';

export interface AsmOptions {
  /** Name of the main file, for messages and relative includes. */
  fileName?: string;
  /** Reads an INCLUDE (as text) or an INCBIN (as bytes). */
  readFile?: (path: string, binary: boolean) => string | Uint8Array;
  /** Symbols defined before assembly. */
  defines?: Record<string, number>;
}

export interface AsmResult {
  /** The 64K address space with the assembled bytes. */
  memory: Uint8Array;
  /** Lowest and highest address written (inclusive), or undefined if nothing. */
  start: number | undefined;
  end: number | undefined;
  /** For each address, whether a byte was emitted there. */
  written: Uint8Array;
  symbols: Map<string, number>;
  /**
   * The names of `symbols` that are labels (addresses in the code), not EQU
   * constants: a profiler maps the program counter to the label before it.
   */
  labels: Set<string>;
}

export class AsmError extends Error {
  constructor(
    message: string,
    readonly file: string,
    readonly line: number,
  ) {
    super(`${file}:${line}: ${message}`);
  }
}

// ---- Instruction table ------------------------------------------------------

/** A byte of an instruction template: fixed, or taken from an operand. */
type Slot = number | 'n' | 'nl' | 'nh' | 'd' | 'e';

interface Pattern {
  operands: string[];
  bytes: Slot[];
}

let table: Map<string, Pattern[]> | undefined;

function splitInstruction(text: string): [string, string[]] {
  const space = text.indexOf(' ');
  if (space < 0) return [text, []];
  return [text.slice(0, space), splitOperands(text.slice(space + 1))];
}

/** Adds the instruction made of the fixed bytes, decoded with sample operands. */
function learn(into: Map<string, Pattern[]>, fixed: number[], indexedBits = false): void {
  const sample = indexedBits ? [fixed[0], fixed[1], 0x12, fixed[2]] : [...fixed, 0x12, 0x34, 0x56];
  const ins = disassemble((addr) => sample[addr] ?? 0, 0);
  if (ins.text.includes('NOP*')) return;
  let text = ins.text;
  const bytes: Slot[] = [];
  const indexed = /\((I[XY])\+&12\)/.exec(text);
  if (indexedBits) bytes.push(fixed[0], fixed[1], 'd', fixed[2]);
  else {
    bytes.push(...fixed);
    const extra = ins.length - fixed.length;
    if (indexed) {
      bytes.push('d');
      if (extra === 2) bytes.push('n');
    } else if (extra === 2) bytes.push('nl', 'nh');
    else if (extra === 1) bytes.push(/^(JR|DJNZ)\b/.test(text) ? 'e' : 'n');
  }
  if (indexed) text = text.replace(indexed[0], `(${indexed[1]}+d)`);
  text = text.replace('&3412', 'nn');
  if (bytes.includes('e'))
    text = text.replace(`&${(ins.length + 0x12).toString(16).toUpperCase().padStart(4, '0')}`, 'e');
  text = text.replace(indexed ? '&34' : '&12', 'n');
  const [mnemonic, operands] = splitInstruction(text);
  const list = into.get(mnemonic) ?? [];
  const key = operands.join(',');
  // The first (shortest, documented) encoding wins over its duplicates.
  if (!list.some((p) => p.operands.join(',') === key)) list.push({ operands, bytes });
  into.set(mnemonic, list);
}

function instructionTable(): Map<string, Pattern[]> {
  if (table) return table;
  const result = new Map<string, Pattern[]>();
  for (let op = 0; op < 256; op++) {
    if (op === 0xcb || op === 0xdd || op === 0xed || op === 0xfd) continue;
    learn(result, [op]);
  }
  for (let op = 0; op < 256; op++) learn(result, [0xcb, op]);
  for (let op = 0; op < 256; op++) learn(result, [0xed, op]);
  for (const prefix of [0xdd, 0xfd]) {
    for (let op = 0; op < 256; op++) {
      if (op === 0xcb || op === 0xdd || op === 0xed || op === 0xfd) continue;
      learn(result, [prefix, op]);
    }
    for (let op = 0; op < 256; op++) learn(result, [prefix, 0xcb, op], true);
  }
  table = result;
  return result;
}

// ---- Operands ---------------------------------------------------------------

const KEYWORDS = new Set([
  'A', 'B', 'C', 'D', 'E', 'H', 'L', 'I', 'R', 'F',
  'AF', "AF'", 'BC', 'DE', 'HL', 'SP', 'IX', 'IY', 'IXH', 'IXL', 'IYH', 'IYL',
  'NZ', 'Z', 'NC', 'PO', 'PE', 'P', 'M',
  '(HL)', '(BC)', '(DE)', '(SP)', '(C)', '(IX)', '(IY)',
]); // prettier-ignore

/** A character constant, such as 'A' or '\'' (the backslash only makes a quote a character). */
const CHARACTER = /^'(\\?.)'/u;

/** Splits on the commas that are outside parentheses and quotes. */
function splitOperands(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = '';
  let current = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const character = quote ? null : CHARACTER.exec(text.slice(i));
    if (character && !/AF$/i.test(current.trim())) {
      current += character[0];
      i += character[0].length - 1;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = '';
    } else if ((ch === '"' || ch === "'") && !/AF$/i.test(current.trim())) quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

/** Whether the parentheses at both ends of the text belong together. */
function wrapped(text: string): boolean {
  if (!text.startsWith('(') || !text.endsWith(')')) return false;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')') depth--;
    if (depth === 0 && i < text.length - 1) return false;
  }
  return true;
}

type Operand =
  | { kind: 'keyword'; text: string }
  | { kind: 'imm'; expr: string }
  | { kind: 'ind'; expr: string }
  | { kind: 'idx'; reg: string; expr: string };

function parseOperand(text: string): Operand {
  const compact = text.replace(/\s+/g, '').toUpperCase();
  const keyword = compact === "AF'" ? "AF'" : compact;
  if (KEYWORDS.has(keyword)) return { kind: 'keyword', text: keyword };
  if (wrapped(text.trim())) {
    const inner = text.trim().slice(1, -1).trim();
    const index = /^(I[XY])\s*([+-].*)$/i.exec(inner);
    if (index) return { kind: 'idx', reg: index[1].toUpperCase(), expr: index[2] };
    return { kind: 'ind', expr: inner };
  }
  return { kind: 'imm', expr: text.trim() };
}

// ---- Expressions --------------------------------------------------------------

class Unresolved extends Error {}

/** The last character code the CPC shares with ASCII: above, its codes are graphic symbols. */
const ASCII_MAX = 0x7f;

/** The code of a character of the source, which must be the same on the CPC. */
function characterCode(ch: string): number {
  const code = ch.codePointAt(0) ?? 0;
  if (code > ASCII_MAX) throw new Error(`Character "${ch}" is not ASCII`);
  return code;
}

type Token = { type: 'num'; value: number } | { type: 'sym'; name: string } | { type: 'op'; op: string };

/** Whether a value can start here: & $ % are then number prefixes, else operators. */
function valueStarts(tokens: Token[]): boolean {
  const last = tokens.at(-1);
  return !last || (last.type === 'op' && last.op !== ')' && last.op !== '$');
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const number = (digits: string, radix: number): number => {
    const value = parseInt(digits, radix);
    if (Number.isNaN(value)) throw new Error(`Bad number in "${text}"`);
    return value;
  };
  while (i < text.length) {
    const rest = text.slice(i);
    let m: RegExpExecArray | null;
    if (/^\s/.test(rest)) {
      i++;
    } else if (
      (m = /^0x([0-9a-f]+)/i.exec(rest)) ||
      (valueStarts(tokens) && ((m = /^(?:&|#)([0-9a-f]+)/i.exec(rest)) || (m = /^\$([0-9a-f]+)/i.exec(rest))))
    ) {
      tokens.push({ type: 'num', value: number(m[1], 16) });
      i += m[0].length;
    } else if ((m = /^([0-9][0-9a-f]*)h\b/i.exec(rest))) {
      // before 0b: 0B1h is the hexadecimal &B1, not the binary 0b1 and an h
      tokens.push({ type: 'num', value: number(m[1], 16) });
      i += m[0].length;
    } else if ((m = /^0b([01]+)/i.exec(rest)) || (valueStarts(tokens) && (m = /^%([01]+)/.exec(rest)))) {
      tokens.push({ type: 'num', value: number(m[1], 2) });
      i += m[0].length;
    } else if ((m = /^[0-9]+/.exec(rest))) {
      tokens.push({ type: 'num', value: number(m[0], 10) });
      i += m[0].length;
    } else if ((m = CHARACTER.exec(rest)) || (m = /^"(.)"/u.exec(rest))) {
      // a one-character string is its code, as in db "A"+&80
      tokens.push({ type: 'num', value: characterCode(m[1].replace(/^\\(?=.)/u, '')) });
      i += m[0].length;
    } else if ((m = /^[A-Za-z_.@][\w.@]*/.exec(rest))) {
      tokens.push({ type: 'sym', name: m[0] });
      i += m[0].length;
    } else if ((m = /^(<<|>>|<=|>=|==|!=|&&|\|\||[-+*/%&|^~()<>!$])/.exec(rest))) {
      tokens.push({ type: 'op', op: m[0] });
      i += m[0].length;
    } else throw new Error(`Unexpected "${rest[0]}" in "${text}"`);
  }
  return tokens;
}

/** Binary operators, from the loosest to the tightest. */
const BINARY: string[][] = [
  ['||'],
  ['&&'],
  ['|'],
  ['^'],
  ['&'],
  ['==', '!='],
  ['<', '>', '<=', '>='],
  ['<<', '>>'],
  ['+', '-'],
  ['*', '/', '%'],
];

const divide = (a: number, b: number, op: (x: number, y: number) => number): number => {
  if (b === 0) throw new Error('Division by zero');
  return op(a, b);
};

const OPERATIONS: Record<string, (a: number, b: number) => number> = {
  '||': (a, b) => (a || b ? 1 : 0),
  '&&': (a, b) => (a && b ? 1 : 0),
  '|': (a, b) => a | b,
  '^': (a, b) => a ^ b,
  '&': (a, b) => a & b,
  '==': (a, b) => (a === b ? 1 : 0),
  '!=': (a, b) => (a !== b ? 1 : 0),
  '<': (a, b) => (a < b ? 1 : 0),
  '>': (a, b) => (a > b ? 1 : 0),
  '<=': (a, b) => (a <= b ? 1 : 0),
  '>=': (a, b) => (a >= b ? 1 : 0),
  '<<': (a, b) => a << b,
  '>>': (a, b) => a >> b,
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => divide(a, b, (x, y) => Math.trunc(x / y)),
  '%': (a, b) => divide(a, b, (x, y) => x % y),
};

const applyBinary = (op: string, a: number, b: number): number => OPERATIONS[op](a, b);

class ExpressionParser {
  private pos = 0;
  constructor(
    private readonly tokens: Token[],
    private readonly lookup: (name: string) => number,
    private readonly here: number,
  ) {}

  parse(): number {
    const value = this.binary(0);
    if (this.pos < this.tokens.length) throw new Error('Unexpected text after the expression');
    return value;
  }

  private peekOp(): string | undefined {
    const t = this.tokens[this.pos] as Token | undefined;
    return t?.type === 'op' ? t.op : undefined;
  }

  private binary(level: number): number {
    if (level === BINARY.length) return this.unary();
    let value = this.binary(level + 1);
    for (;;) {
      const op = this.peekOp();
      if (op === undefined || !BINARY[level].includes(op)) return value;
      this.pos++;
      value = applyBinary(op, value, this.binary(level + 1));
    }
  }

  private unary(): number {
    const op = this.peekOp();
    if (op === '-' || op === '+' || op === '~' || op === '!') {
      this.pos++;
      const v = this.unary();
      return op === '-' ? -v : op === '~' ? ~v : op === '!' ? (v ? 0 : 1) : v;
    }
    return this.primary();
  }

  private primary(): number {
    const t = this.tokens[this.pos++] as Token | undefined;
    if (!t) throw new Error('Missing value');
    if (t.type === 'num') return t.value;
    if (t.type === 'sym') {
      const fn = t.name.toUpperCase();
      if ((fn === 'LOW' || fn === 'HIGH') && this.peekOp() === '(') {
        const v = this.primary();
        return fn === 'LOW' ? v & 0xff : (v >> 8) & 0xff;
      }
      return this.lookup(t.name);
    }
    if (t.op === '$') return this.here;
    if (t.op === '(') {
      const v = this.binary(0);
      if (this.peekOp() !== ')') throw new Error('Missing )');
      this.pos++;
      return v;
    }
    throw new Error(`Unexpected "${t.op}"`);
  }
}

// ---- Assembler --------------------------------------------------------------

interface Line {
  text: string;
  file: string;
  line: number;
}

interface Pass {
  pc: number;
  final: boolean;
  changed: boolean;
}

const DIRECTIVES = new Set([
  'ORG', 'EQU', 'DB', 'DEFB', 'BYTE', 'DM', 'DEFM', 'DW', 'DEFW', 'WORD', 'DS', 'DEFS',
  'ALIGN', 'INCBIN', 'INCLUDE', 'IF', 'ELSE', 'ENDIF', 'REPT', 'ENDR', 'ASSERT', 'END',
]); // prettier-ignore

/** ALU instructions also written with an explicit "A,". */
const ALU_ALIASES = new Set(['SUB', 'AND', 'XOR', 'OR', 'CP']);

/** ALU instructions also written without their "A," (as Maxam and WinAPE accept). */
const IMPLICIT_A = new Set(['ADD', 'ADC', 'SBC']);

/** The highest address: code does not wrap round to 0. */
const LAST_ADDRESS = 0xffff;

class Assembler {
  readonly memory = new Uint8Array(0x10000);
  readonly written = new Uint8Array(0x10000);
  readonly symbols = new Map<string, number>();
  readonly labels = new Set<string>();
  private readonly pass: Pass = { pc: 0, final: false, changed: false };
  private global = '';
  private current: Line = { text: '', file: '', line: 0 };
  private readonly binaries = new Map<string, Uint8Array>();
  private readonly definedThisPass = new Set<string>();
  /**
   * EQU symbols whose value used a symbol not yet known: they count as unknown
   * until resolved, so a circular definition is reported instead of giving 0.
   */
  private readonly provisional = new Set<string>();
  /** Whether the last evaluation met a symbol not yet known. */
  private unresolved = false;
  /** The address of the statement being assembled: the value of $. */
  private statementPc = 0;

  constructor(private readonly options: AsmOptions) {
    for (const [name, value] of Object.entries(options.defines ?? {}))
      this.symbols.set(name.toUpperCase(), value);
  }

  run(source: string): AsmResult {
    const lines = this.expand(source, this.options.fileName ?? 'source.asm', 0);
    for (let n = 0; ; n++) {
      this.pass.final = false;
      this.runPass(lines);
      if (!this.pass.changed) break;
      if (n > 20) throw new AsmError('Symbols do not settle', this.current.file, this.current.line);
    }
    this.memory.fill(0);
    this.written.fill(0);
    this.pass.final = true;
    this.runPass(lines);
    let start: number | undefined;
    let end: number | undefined;
    for (let a = 0; a < 0x10000; a++) {
      if (!this.written[a]) continue;
      start ??= a;
      end = a;
    }
    return {
      memory: this.memory,
      written: this.written,
      start,
      end,
      symbols: this.symbols,
      labels: this.labels,
    };
  }

  /** Reads the INCLUDEd files and unrolls REPT blocks, keeping track of positions. */
  private expand(source: string, file: string, depth: number): Line[] {
    if (depth > 16) throw new AsmError('INCLUDE nested too deep', file, 0);
    const out: Line[] = [];
    const raw = source.split(/\r?\n/);
    for (let i = 0; i < raw.length; i++) {
      const text = stripComment(raw[i]);
      const include = /^\s*include\s+"([^"]+)"\s*$/i.exec(text);
      if (include) {
        const read = this.options.readFile;
        if (!read) throw new AsmError('INCLUDE needs a file reader', file, i + 1);
        out.push(...this.expand(String(read(include[1], false)), include[1], depth + 1));
        continue;
      }
      out.push({ text, file, line: i + 1 });
    }
    return out;
  }

  private runPass(lines: Line[]): void {
    this.pass.pc = 0;
    this.pass.changed = false;
    this.definedThisPass.clear();
    this.global = '';
    const conditions: boolean[] = [];
    const elseSeen: boolean[] = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      this.current = line;
      try {
        // a word followed by ":" is a label, never a directive
        const word = /^\s*(\w+)(?!\w|\s*:)/.exec(line.text)?.[1].toUpperCase();
        const active = conditions.every(Boolean);
        if (word === 'IF') {
          conditions.push(active ? this.evaluate(line.text.replace(/^\s*if/i, ''), true) !== 0 : false);
          elseSeen.push(false);
          continue;
        }
        if (word === 'ELSE') {
          if (!conditions.length) throw new Error('ELSE without IF');
          if (elseSeen.at(-1)) throw new Error('Two ELSE for one IF');
          elseSeen[elseSeen.length - 1] = true;
          conditions[conditions.length - 1] = !conditions[conditions.length - 1];
          continue;
        }
        if (word === 'ENDIF') {
          if (!conditions.length) throw new Error('ENDIF without IF');
          conditions.pop();
          elseSeen.pop();
          continue;
        }
        if (!active) continue;
        if (word === 'REPT') {
          const count = this.evaluate(line.text.replace(/^\s*rept/i, ''), true);
          const end = this.findEndr(lines, i);
          const body = lines.slice(i + 1, end);
          const unrolled: Line[] = [];
          for (let k = 0; k < count; k++) unrolled.push(...body);
          lines.splice(i, end - i + 1, ...unrolled);
          i--;
          continue;
        }
        if (word === 'END') break;
        this.statement(line.text);
      } catch (error) {
        if (error instanceof AsmError) throw error;
        throw new AsmError((error as Error).message, line.file, line.line);
      }
    }
    if (conditions.length) throw new AsmError('IF without ENDIF', this.current.file, this.current.line);
  }

  private findEndr(lines: Line[], from: number): number {
    let depth = 0;
    for (let j = from + 1; j < lines.length; j++) {
      const w = /^\s*(\w+)/.exec(lines[j].text)?.[1].toUpperCase();
      if (w === 'REPT') depth++;
      else if (w === 'ENDR') {
        if (depth === 0) return j;
        depth--;
      }
    }
    throw new Error('REPT without ENDR');
  }

  private statement(text: string): void {
    this.statementPc = this.pass.pc;
    let rest = text;
    // label: | label EQU x | label = x
    const label = /^\s*([A-Za-z_.@][\w.@]*)\s*:/.exec(rest);
    const assign = /^\s*([A-Za-z_.@][\w.@]*)\s*:?\s*(?:=|\bequ\b)\s*(.+)$/i.exec(rest);
    if (assign) {
      const value = this.evaluate(assign[2], false);
      this.define(assign[1], value, false, this.unresolved);
      return;
    }
    if (label) {
      this.define(label[1], this.pass.pc);
      rest = rest.slice(label[0].length);
    }
    rest = rest.trim();
    if (!rest) return;
    const m = /^(\w+)\s*(.*)$/.exec(rest);
    if (!m) throw new Error(`Cannot read "${rest}"`);
    const mnemonic = m[1].toUpperCase();
    const args = m[2].trim();
    if (DIRECTIVES.has(mnemonic)) this.directive(mnemonic, args);
    else this.instruction(mnemonic, args);
  }

  private qualify(name: string): string {
    const upper = name.toUpperCase();
    return upper.startsWith('.') ? this.global + upper : upper;
  }

  private define(name: string, value: number, scope = true, provisional = false): void {
    if (scope && !name.startsWith('.')) this.global = name.toUpperCase();
    const key = this.qualify(name);
    if (this.definedThisPass.has(key)) throw new Error(`Symbol ${name} is defined twice`);
    this.definedThisPass.add(key);
    if (scope) this.labels.add(key);
    if (provisional !== this.provisional.has(key)) {
      // another pass, for the symbols that use this one
      this.pass.changed = true;
      if (provisional) this.provisional.add(key);
      else this.provisional.delete(key);
    }
    const old = this.symbols.get(key);
    if (old !== value) {
      if (old !== undefined && this.pass.final) throw new Error(`Symbol ${name} has two values`);
      this.pass.changed = true;
      this.symbols.set(key, value);
    }
  }

  /** Evaluates an expression; unknown symbols give 0 until the final pass, unless required now. */
  private evaluate(text: string, required: boolean): number {
    const lookup = (name: string): number => {
      const key = this.qualify(name);
      const value = this.symbols.get(key);
      const provisional = this.provisional.has(key);
      if (provisional && this.pass.final)
        throw new Error(
          `Symbol ${name} cannot be resolved: its definition is circular or uses an unknown symbol`,
        );
      // a required value takes a provisional symbol's guess until the final pass, as it always did
      if (value === undefined || (provisional && !required)) {
        if (this.pass.final || required) throw new Error(`Unknown symbol ${name}`);
        throw new Unresolved();
      }
      return value;
    };
    this.unresolved = false;
    try {
      return new ExpressionParser(tokenize(text), lookup, this.statementPc).parse();
    } catch (error) {
      if (!(error instanceof Unresolved)) throw error;
      this.unresolved = true;
      return 0;
    }
  }

  private emit(byte: number): void {
    const pc = this.pass.pc & LAST_ADDRESS;
    if (this.pass.final) {
      if (this.pass.pc > LAST_ADDRESS) throw new Error('Code goes past &FFFF');
      if (this.written[pc]) throw new Error(`Address &${pc.toString(16).toUpperCase()} written twice`);
      this.memory[pc] = byte & 0xff;
      this.written[pc] = 1;
    }
    this.pass.pc++;
  }

  private checked(value: number, min: number, max: number, what: string): number {
    if (this.pass.final && (value < min || value > max)) throw new Error(`${what} out of range: ${value}`);
    return value;
  }

  private directive(name: string, args: string): void {
    switch (name) {
      case 'ORG':
        this.pass.pc = this.evaluate(args, true) & LAST_ADDRESS;
        return;
      case 'DB': case 'DEFB': case 'BYTE': case 'DM': case 'DEFM':
        this.bytes(args);
        return;
      case 'DW': case 'DEFW': case 'WORD':
        for (const item of splitOperands(args)) this.word(this.evaluate(item, false));
        return;
      case 'DS': case 'DEFS': {
        const [count, fill] = splitOperands(args) as [string, string?];
        const n = this.checked(this.evaluate(count, true), 0, Infinity, 'DS count');
        const f = fill ? this.checked(this.evaluate(fill, false), -128, 255, 'Byte') : 0;
        for (let k = 0; k < n; k++) this.emit(f);
        return;
      }
      case 'ALIGN': {
        const n = this.evaluate(args, true);
        while (this.pass.pc % n) this.emit(0);
        return;
      }
      default:
        this.otherDirective(name, args);
    }
  } // prettier-ignore

  private otherDirective(name: string, args: string): void {
    if (name === 'INCBIN') {
      const path = /^"([^"]+)"$/.exec(args)?.[1];
      if (!path) throw new Error('INCBIN "file"');
      for (const b of this.binary(path)) this.emit(b);
    } else if (name === 'ASSERT') {
      if (!this.pass.final) return;
      const [condition, message] = splitOperands(args) as [string, string?];
      if (!this.evaluate(condition, true)) throw new Error(`Assertion failed: ${message ?? condition}`);
    } else throw new Error(`${name} is misplaced`);
  }

  private bytes(args: string): void {
    for (const item of splitOperands(args)) {
      // single and double quotes alike; '\'' is a character, not a string
      const string = /^"([^"]*)"$/.exec(item) ?? (/^'\\.'$/.test(item) ? null : /^'([^']*)'$/.exec(item));
      if (string) for (const ch of string[1]) this.emit(characterCode(ch));
      else this.emit(this.checked(this.evaluate(item, false), -128, 255, 'Byte'));
    }
  }

  private word(value: number): void {
    const v = this.checked(value, -32768, 65535, 'Word');
    this.emit(v);
    this.emit(v >> 8);
  }

  private binary(path: string): Uint8Array {
    let data = this.binaries.get(path);
    if (!data) {
      const read = this.options.readFile;
      if (!read) throw new Error('INCBIN needs a file reader');
      const content = read(path, true);
      data = typeof content === 'string' ? new TextEncoder().encode(content) : content;
      this.binaries.set(path, data);
    }
    return data;
  }

  private instruction(mnemonic: string, args: string): void {
    const patterns = instructionTable().get(mnemonic);
    if (!patterns) throw new Error(`Unknown instruction ${mnemonic}`);
    let operands = args ? splitOperands(args).map(parseOperand) : [];
    if (ALU_ALIASES.has(mnemonic) && operands.length === 2) {
      const first = operands[0];
      if (first.kind === 'keyword' && first.text === 'A') operands = operands.slice(1);
    }
    if (IMPLICIT_A.has(mnemonic) && operands.length === 1)
      operands = [{ kind: 'keyword', text: 'A' }, ...operands];
    // IN F,(C) (ED 70) only sets the flags: the disassembler writes it IN (C)
    if (
      mnemonic === 'IN' &&
      operands.length === 2 &&
      operands[0].kind === 'keyword' &&
      operands[0].text === 'F'
    )
      operands = operands.slice(1);
    for (const pattern of patterns) {
      const values = this.match(pattern, operands);
      if (values) {
        this.encode(pattern, values);
        return;
      }
    }
    throw new Error(`Invalid operands for ${mnemonic}: ${args}`);
  }

  /** The operand values (expressions) if the operands fit the pattern. */
  private match(pattern: Pattern, operands: Operand[]): Record<string, string> | undefined {
    if (pattern.operands.length !== operands.length) return undefined;
    const values: Record<string, string> = {};
    for (let k = 0; k < operands.length; k++) {
      if (!this.fits(pattern.operands[k], operands[k], values)) return undefined;
    }
    return values;
  }

  /** Whether an operand fits a pattern operand; stores its expression in values. */
  private fits(want: string, have: Operand, values: Record<string, string>): boolean {
    if (want === 'n' || want === 'nn' || want === 'e') {
      if (have.kind === 'imm') values[want] = have.expr;
      return have.kind === 'imm';
    }
    if (want === '(n)' || want === '(nn)') {
      if (have.kind === 'ind') values[want.slice(1, -1)] = have.expr;
      return have.kind === 'ind';
    }
    if (/^\(I[XY]\+d\)$/.test(want)) {
      const reg = want.slice(1, 3);
      if (have.kind === 'idx' && have.reg === reg) values.d = have.expr;
      else if (have.kind === 'keyword' && have.text === `(${reg})`) values.d = '0';
      else return false;
      return true;
    }
    if (/^(&[0-9A-F]+|[0-9])$/.test(want)) {
      const literal = want.startsWith('&') ? parseInt(want.slice(1), 16) : Number(want);
      if (have.kind !== 'imm') return false;
      // a bit number, RST or IM operand not yet known: every choice has the same size
      const value = this.evaluate(have.expr, false);
      return this.unresolved || value === literal;
    }
    return have.kind === 'keyword' && have.text === want;
  }

  private encode(pattern: Pattern, values: Record<string, string>): void {
    const start = this.pass.pc;
    for (const slot of pattern.bytes) {
      if (typeof slot === 'number') this.emit(slot);
      else if (slot === 'n') this.emit(this.checked(this.evaluate(values.n, false), -128, 255, 'Byte'));
      else if (slot === 'nl') this.word(this.evaluate(values.nn, false));
      else if (slot === 'd')
        this.emit(this.checked(this.evaluate(values.d, false), -128, 127, 'Index offset'));
      else if (slot === 'e') {
        const target = this.evaluate(values.e, false);
        const offset = this.pass.final ? target - ((start + pattern.bytes.length) & 0xffff) : 0;
        this.emit(this.checked(offset, -128, 127, 'Relative jump'));
      }
    }
  }
}

function stripComment(line: string): string {
  let quote = '';
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === '"') quote = ch;
    else if (ch === "'" && !/AF$/i.test(line.slice(0, i).trimEnd())) {
      // a character constant, or a string in single quotes
      const character = CHARACTER.exec(line.slice(i));
      if (character) i += character[0].length - 1;
      else quote = ch;
    } else if (ch === ';') return line.slice(0, i);
  }
  return line;
}

export function assemble(source: string, options: AsmOptions = {}): AsmResult {
  return new Assembler(options).run(source);
}

/** The instruction patterns, e.g. "LD (IX+d),n", for tests and documentation. */
export function instructionPatterns(): string[] {
  const list: string[] = [];
  for (const [mnemonic, patterns] of instructionTable()) {
    for (const p of patterns) list.push(p.operands.length ? `${mnemonic} ${p.operands.join(',')}` : mnemonic);
  }
  return list;
}
