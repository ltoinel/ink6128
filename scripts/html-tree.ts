/**
 * A small HTML reader for the build scripts: enough of the page (index.html)
 * to find an element and read its text, without a DOM. It reads the markup the
 * page is written in, not any HTML: tags close in order, scripts and styles
 * are kept as raw text.
 */

export interface Element {
  tag: string;
  attributes: Readonly<Record<string, string | undefined>>;
  children: Node[];
}
export type Node = Element | string;

/** Elements that have no closing tag. */
const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'wbr',
]);
/** Elements whose content is text, not markup. */
const RAW_TEXT_TAGS = new Set(['script', 'style']);

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/** The text an HTML text or attribute value stands for: &amp; is &, &#233; is é. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (entity, name: string) => {
    if (name.startsWith('#x') || name.startsWith('#X'))
      return String.fromCodePoint(parseInt(name.slice(2), 16));
    if (name.startsWith('#')) return String.fromCodePoint(Number(name.slice(1)));
    return NAMED_ENTITIES[name.toLowerCase()] ?? entity;
  });
}

function parseAttributes(source: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const [, name, value] of source.matchAll(/([^\s=/>]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>]+))?/g)) {
    const raw = (value as string | undefined) ?? '';
    attributes[name.toLowerCase()] = decodeEntities(/^["']/.test(raw) ? raw.slice(1, -1) : raw);
  }
  return attributes;
}

/** The document as a tree, under a root element whose tag is ''. Text nodes keep their entities. */
export function parseHtml(html: string): Element {
  const root: Element = { tag: '', attributes: {}, children: [] };
  const open: Element[] = [root];
  const tokens = /<!--[\s\S]*?-->|<!doctype[^>]*>|<(\/?)([a-z][\w-]*)([^>]*)>|[^<]+|</gi;
  for (let match = tokens.exec(html); match; match = tokens.exec(html)) {
    const parent = open[open.length - 1];
    const [token, closing, name, attributes] = match as unknown as [
      string,
      string | undefined,
      string | undefined,
      string | undefined,
    ];
    if (name === undefined) {
      if (!token.startsWith('<!')) parent.children.push(token);
      continue;
    }
    const tag = name.toLowerCase();
    if (closing) {
      const at = open.map((element) => element.tag).lastIndexOf(tag);
      if (at > 0) open.length = at;
      continue;
    }
    const element: Element = { tag, attributes: parseAttributes(attributes ?? ''), children: [] };
    parent.children.push(element);
    if (RAW_TEXT_TAGS.has(tag)) {
      const end = html.toLowerCase().indexOf(`</${tag}`, tokens.lastIndex);
      const stop = end < 0 ? html.length : end;
      element.children.push(html.slice(tokens.lastIndex, stop));
      tokens.lastIndex = stop;
    } else if (!VOID_TAGS.has(tag) && !attributes?.trimEnd().endsWith('/')) {
      open.push(element);
    }
  }
  return root;
}

export const isElement = (node: Node): node is Element => typeof node !== 'string';

/** Every element under `node`, in document order, that `test` accepts. */
export function findAll(node: Element, test: (element: Element) => boolean): Element[] {
  const found: Element[] = [];
  for (const child of node.children) {
    if (!isElement(child)) continue;
    if (test(child)) found.push(child);
    found.push(...findAll(child, test));
  }
  return found;
}

export const findFirst = (node: Element, test: (element: Element) => boolean): Element | undefined =>
  findAll(node, test)[0];

export const byId =
  (id: string) =>
  (element: Element): boolean =>
    element.attributes.id === id;

/** The text of a node as a reader sees it: tags dropped, entities decoded, spaces squeezed. */
export function textOf(node: Node): string {
  const raw = (n: Node): string => (isElement(n) ? n.children.map(raw).join('') : n);
  return decodeEntities(raw(node).replace(/\s+/g, ' ')).trim();
}
