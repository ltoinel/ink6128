/**
 * The page's structured data (schema.org JSON-LD), for search and answer
 * engines: the WebApplication of index.html, completed with the version, the
 * date and the features, and a FAQPage built from the questions and answers
 * of the help (#help-faq). Each language page gets it in its own language:
 * the FAQ is read from the page once its texts are translated.
 */
import { byId, findFirst, isElement, parseHtml, textOf } from './html-tree';

/** One question of the help's FAQ, as plain text. */
export interface FaqEntry {
  question: string;
  answer: string;
}

/** The section of the help that holds the questions: each <h3> is a question, what follows it the answer. */
export const FAQ_SECTION = 'help-faq';

const JSON_LD = /(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/;

/** The questions and answers of the help's FAQ, in the language of `html`. */
export function faqEntries(html: string): FaqEntry[] {
  const section = findFirst(parseHtml(html), byId(FAQ_SECTION));
  if (!section) return [];
  const entries: FaqEntry[] = [];
  let answer: string[] = [];
  const close = (): void => {
    const last = entries.at(-1);
    if (last) last.answer = answer.filter(Boolean).join(' ');
    answer = [];
  };
  for (const child of section.children) {
    if (isElement(child) && child.tag === 'h3') {
      close();
      entries.push({ question: textOf(child), answer: '' });
    } else if (entries.length > 0 && !(isElement(child) && child.tag === 'h2')) {
      answer.push(textOf(child));
    }
  }
  close();
  return entries;
}

type JsonObject = Record<string, unknown>;
const isObject = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The page's WebApplication data, whether it stands alone or sits in an @graph. */
export function readWebApplication(html: string): JsonObject {
  const source = JSON_LD.exec(html)?.[2];
  if (source === undefined) throw new Error('No <script type="application/ld+json"> in the page');
  const data: unknown = JSON.parse(source);
  const nodes: unknown[] = isObject(data) && Array.isArray(data['@graph']) ? data['@graph'] : [data];
  const app = nodes.find((node) => isObject(node) && node['@type'] === 'WebApplication');
  if (!isObject(app)) throw new Error('No WebApplication in the structured data');
  return app;
}

/** What the structured data says in the page's language, and what the build adds. */
export interface StructuredDataTexts {
  language: string;
  /** The page's address. */
  url: string;
  description: string;
  features: readonly string[];
  /** The version and the day of the build; kept from the page when left out. */
  version?: string;
  dateModified?: string;
}

/** The structured data of a page: its WebApplication, and its FAQ when it has one. */
export function structuredData(html: string, texts: StructuredDataTexts): JsonObject {
  const template = Object.fromEntries(
    Object.entries(readWebApplication(html)).filter(([key]) => key !== '@context'),
  );
  const app: JsonObject = {
    ...template,
    url: texts.url,
    description: texts.description,
    featureList: [...texts.features],
    softwareVersion: texts.version ?? template.softwareVersion,
    dateModified: texts.dateModified ?? template.dateModified,
  };
  const graph: JsonObject[] = [app];
  const faq = faqEntries(html);
  if (faq.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      url: `${texts.url}#${FAQ_SECTION}`,
      inLanguage: texts.language,
      mainEntity: faq.map(({ question, answer }) => ({
        '@type': 'Question',
        name: question,
        acceptedAnswer: { '@type': 'Answer', text: answer },
      })),
    });
  }
  return { '@context': 'https://schema.org', '@graph': graph };
}

/** The page with `data` as its JSON-LD. "</" is escaped so no text can close the script. */
export function setStructuredData(html: string, data: JsonObject): string {
  if (!JSON_LD.test(html)) throw new Error('No <script type="application/ld+json"> in the page');
  const json = JSON.stringify(data, null, 2).replace(/<\//g, '<\\/').replace(/\n/g, '\n      ');
  return html.replace(
    JSON_LD,
    (_match, open: string, _old: string, end: string) => `${open}\n      ${json}\n    ${end}`,
  );
}
