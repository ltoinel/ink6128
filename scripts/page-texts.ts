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

/** The content of the element whose opening tag ends at `from`, up to its closing tag. */
function content(html: string, name: string, from: number): string {
  const tags = new RegExp(`<(/?)${name}\\b[^>]*>`, 'g');
  tags.lastIndex = from;
  let depth = 1;
  for (let match = tags.exec(html); match; match = tags.exec(html)) {
    depth += match[1] ? -1 : 1;
    if (depth === 0) return html.slice(from, match.index);
  }
  throw new Error(`No closing </${name}>`);
}

export function pageTexts(html: string): Map<string, string> {
  const texts = new Map<string, string>();
  for (const tag of html.matchAll(/<(\w+)\b[^>]*>/g)) {
    for (const [marker, target] of MARKERS) {
      const key = attribute(tag[0], marker);
      if (key === undefined) continue;
      const english = target
        ? (attribute(tag[0], target) ?? '')
        : content(html, tag[1], tag.index + tag[0].length);
      const text = squeeze(english);
      const known = texts.get(key);
      if (known !== undefined && known !== text) throw new Error(`${key} has two English texts`);
      texts.set(key, text);
    }
  }
  return texts;
}

if (process.argv[1]?.endsWith('page-texts.ts')) {
  const texts = pageTexts(readFileSync('index.html', 'utf8'));
  console.log(JSON.stringify(Object.fromEntries(texts), null, 2));
}
