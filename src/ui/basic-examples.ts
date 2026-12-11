/**
 * The BASIC examples of basic/, published next to the page by
 * scripts/build-basic.ts: their header, their list, and the name a listing
 * gets on the CPC's disc. No DOM here; basic-editor.ts shows them.
 */
import { siteRoot } from '../i18n/i18n';

/** One entry of basic/index.json. */
export interface ExampleListing {
  /** The file, such as bouncing-ball.bas, next to the index. */
  file: string;
  /** The first REM line. */
  title: string;
  /** The REM lines after the title, joined. */
  description: string;
  /** Lines of the listing. */
  lines: number;
}

/** An example's file name: lower case words joined by hyphens, .bas (issue #67). */
export const EXAMPLE_FILE = /^[a-z0-9]+(-[a-z0-9]+)*\.bas$/;
/** An example is short enough to read in one go: under 100 lines (issue #67). */
export const MAX_EXAMPLE_LINES = 99;
/** AMSDOS names: 8 characters, a dot, 3 for the extension. */
const AMSDOS_NAME_LENGTH = 8;
/** A numbered REM line: "10 REM Snake" gives "Snake". */
const REM_LINE = /^\s*\d+\s+REM\b ?(.*)$/i;

/** The lines of a listing, without the end of the last one. */
export const listingLines = (text: string): string[] =>
  text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');

/**
 * The header of an example: its first REM line is the title, the REM lines
 * that follow (up to an empty REM or the first statement) its description.
 * Throws when there is no title or no description.
 */
export function exampleHeader(text: string): { title: string; description: string } {
  const comments: string[] = [];
  for (const line of listingLines(text)) {
    const rem = REM_LINE.exec(line);
    const comment = rem?.[1].trim();
    if (!comment) break;
    comments.push(comment);
  }
  if (comments.length === 0) throw new Error('An example starts with a REM line giving its title');
  const [title, ...description] = comments;
  if (description.length === 0) throw new Error(`${title}: REM lines after the title say what it shows`);
  return { title, description: description.join(' ') };
}

/** The entry of the index for an example's file. */
export function exampleListing(file: string, text: string): ExampleListing {
  if (!EXAMPLE_FILE.test(file)) throw new Error(`${file}: an example's name is lower-case-words.bas`);
  const lines = listingLines(text).length;
  if (lines > MAX_EXAMPLE_LINES) throw new Error(`${file}: ${lines} lines, at most ${MAX_EXAMPLE_LINES}`);
  return { file, ...exampleHeader(text), lines };
}

/**
 * The name an example gets on the CPC's disc, as AMSDOS wants it: the
 * letters and digits of its file name, cut to 8, in capitals, with .BAS
 * ("bouncing-ball.bas" gives BOUNCING.BAS).
 */
export function exampleDiscName(file: string): string {
  const stem = file
    .replace(/\.bas$/i, '')
    .replace(/[^a-z0-9]/gi, '')
    .slice(0, AMSDOS_NAME_LENGTH)
    .toUpperCase();
  return `${stem || 'EXAMPLE'}.BAS`;
}

function isExample(entry: unknown): entry is ExampleListing {
  if (typeof entry !== 'object' || entry === null) return false;
  const { file, title, description, lines } = entry as Record<string, unknown>;
  return (
    typeof file === 'string' &&
    EXAMPLE_FILE.test(file) &&
    typeof title === 'string' &&
    title !== '' &&
    typeof description === 'string' &&
    typeof lines === 'number'
  );
}

/** The well-formed entries of a basic/index.json; the others are skipped. */
export function parseExampleList(list: unknown): ExampleListing[] {
  if (!Array.isArray(list)) throw new Error('The list of examples is not a list');
  return list.filter((entry: unknown, i) => {
    if (isExample(entry)) return true;
    console.warn(`Skipping entry ${i} of the examples: not a valid example`, entry);
    return false;
  }) as ExampleListing[];
}

/** Where npm run basic writes the examples, next to the page. */
export const examplesUrl = (): string =>
  `${typeof location === 'undefined' ? './' : siteRoot(location.pathname)}basic/`;

async function fetchOk(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status} ${response.statusText}`);
  return response;
}

/** The examples next to the page; throws when they cannot be read. */
export async function loadExampleList(base = examplesUrl()): Promise<ExampleListing[]> {
  return parseExampleList(await (await fetchOk(`${base}index.json`)).json());
}

/** The listing of one example. */
export async function loadExample(file: string, base = examplesUrl()): Promise<string> {
  return (await fetchOk(`${base}${file}`)).text();
}
