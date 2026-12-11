/**
 * What the BASIC editor shows of the syntax check (src/basic/syntax.ts): the
 * marks beside the lines, the summary read to screen readers and the list of
 * problems. DOM-free, so that it is tested; src/ui/basic-editor.ts draws it.
 */
import type { Diagnostic, Severity } from '../basic/syntax';
import type { MessageKey } from '../i18n/en';

/** The check runs once typing pauses this long: within the half second the issue (#65) allows. */
export const CHECK_DELAY_MS = 300;
/** The list stops there: a pasted listing full of errors must not flood the page. */
export const MAX_LISTED = 100;

export type Translate = (key: MessageKey, params?: Readonly<Record<string, string | number>>) => string;

export interface LineMark {
  /** The line of the listing (0 for the first). */
  line: number;
  /** An error outweighs a warning. */
  severity: Severity;
  /** The problems of the line, for the mark's tooltip. */
  problems: Diagnostic[];
}

/** One mark per line with a problem, in the order of the lines. */
export function lineMarks(diagnostics: readonly Diagnostic[]): LineMark[] {
  const marks = new Map<number, LineMark>();
  for (const problem of diagnostics) {
    const mark = marks.get(problem.line);
    if (!mark)
      marks.set(problem.line, { line: problem.line, severity: problem.severity, problems: [problem] });
    else {
      mark.problems.push(problem);
      if (problem.severity === 'error') mark.severity = 'error';
    }
  }
  return [...marks.values()].sort((a, b) => a.line - b.line);
}

export function counts(diagnostics: readonly Diagnostic[]): { errors: number; warnings: number } {
  const errors = diagnostics.filter((problem) => problem.severity === 'error').length;
  return { errors, warnings: diagnostics.length - errors };
}

/** The sentence announced after a check: nothing found, or how many errors and warnings. */
export function summary(diagnostics: readonly Diagnostic[], t: Translate): string {
  return diagnostics.length === 0 ? t('editor.check.ok') : t('editor.check.count', counts(diagnostics));
}

/** Where the problem is: its BASIC line number when it has one, else its row in the listing; columns from 1. */
export function place(problem: Diagnostic, t: Translate): string {
  const column = problem.column + 1;
  return problem.number === undefined
    ? t('editor.check.row', { row: problem.line + 1, column })
    : t('editor.check.line', { number: problem.number, column });
}

/** "Error, line 20, column 4: Unknown command PRIMT". */
export function describe(problem: Diagnostic, t: Translate): string {
  return t('editor.check.item', {
    severity: t(problem.severity === 'error' ? 'editor.check.error' : 'editor.check.warning'),
    place: place(problem, t),
    message: t(problem.message, problem.params),
  });
}

/** The characters of the problem in the text area, to select them. */
export function selection(text: string, problem: Diagnostic): { start: number; end: number } {
  let start = 0;
  for (let line = 0; line < problem.line; line++) {
    const next = text.indexOf('\n', start);
    if (next < 0) break;
    start = next + 1;
  }
  const lineEnd = text.indexOf('\n', start);
  const end = lineEnd < 0 ? text.length : lineEnd;
  const from = Math.min(start + problem.column, end);
  return { start: from, end: Math.min(from + problem.length, end) };
}
