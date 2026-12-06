/**
 * The texts of index.html marked for translation: data-i18n (the element's
 * content), data-i18n-title and data-i18n-aria-label, with their English.
 * Used by the translation tests, and to hand the English to translators:
 * npx tsx scripts/page-texts.ts > en.json
 */
import { readFileSync } from 'node:fs';

const MARKERS = [
  ['data-i18n', ''],
  ['data-i18n-title', 'title'],
  ['data-i18n-aria-label', 'aria-label'],
] as const;

const squeeze = (text: string): string => text.replace(/\s+/g, ' ').trim();

function attribute(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\s${name}=("[^"]*"|'[^']*')`).exec(tag);
  return match?.[1].slice(1, -1);
}

/** Where the content of the element whose opening tag ends at `from` stops: its closing tag. */
function contentEnd(html: string, name: string, from: number): number {
  const tags = new RegExp(`<(/?)${name}\\b[^>]*>`, 'g');
  tags.lastIndex = from;
  let depth = 1;
  for (let match = tags.exec(html); match; match = tags.exec(html)) {
    depth += match[1] ? -1 : 1;
    if (depth === 0) return match.index;
  }
  throw new Error(`No closing </${name}>`);
}

/** One translatable text of the page: its key and where its English sits in the HTML. */
export interface MarkedText {
  key: string;
  /** The English, with its spaces squeezed. */
  text: string;
  start: number;
  end: number;
  /** '' for the element's content, else the attribute holding the text. */
  target: '' | 'title' | 'aria-label';
}

export function markedTexts(html: string): MarkedText[] {
  const found: MarkedText[] = [];
  for (const tag of html.matchAll(/<(\w+)\b[^>]*>/g)) {
    for (const [marker, target] of MARKERS) {
      const key = attribute(tag[0], marker);
      if (key === undefined) continue;
      let start: number;
      let end: number;
      if (target) {
        const value = new RegExp(`\\s${target}=("[^"]*"|'[^']*')`).exec(tag[0]);
        if (!value) throw new Error(`${key}: no ${target} attribute`);
        start = tag.index + value.index + value[0].indexOf(value[1]) + 1;
        end = start + value[1].length - 2;
      } else {
        start = tag.index + tag[0].length;
        end = contentEnd(html, tag[1], start);
      }
      found.push({ key, text: squeeze(html.slice(start, end)), start, end, target });
    }
  }
  return found;
}

export function pageTexts(html: string): Map<string, string> {
  const texts = new Map<string, string>();
  for (const { key, text } of markedTexts(html)) {
    const known = texts.get(key);
    if (known !== undefined && known !== text) throw new Error(`${key} has two English texts`);
    texts.set(key, text);
  }
  return texts;
}

if (process.argv[1]?.endsWith('page-texts.ts')) {
  const texts = pageTexts(readFileSync('index.html', 'utf8'));
  console.log(JSON.stringify(Object.fromEntries(texts), null, 2));
}
