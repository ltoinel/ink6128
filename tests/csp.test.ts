import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LANGUAGES, type Language } from '../src/i18n/i18n';
import { translatePage } from '../scripts/language-pages';

const PAGE = readFileSync('index.html', 'utf8');

/** The Content-Security-Policy of a page, directive by directive. */
function policy(html: string): Map<string, string[]> {
  const content = /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"/.exec(html)?.[1];
  if (content === undefined) throw new Error('No Content-Security-Policy');
  return new Map(
    content
      .split(';')
      .map((part) => part.trim().split(/\s+/))
      .filter(([name]) => name)
      .map(([name, ...values]) => [name, values]),
  );
}

describe('the Content-Security-Policy of the page', () => {
  const csp = policy(PAGE);

  it('runs only the site own scripts, with no eval and no inline script', () => {
    expect(csp.get('default-src')).toEqual(["'self'"]);
    expect(csp.get('script-src')).toEqual(["'self'"]);
    expect(csp.get('object-src')).toEqual(["'none'"]);
    expect(csp.get('base-uri')).toEqual(["'self'"]);
  });

  it('comes before anything the page loads', () => {
    const meta = PAGE.indexOf('http-equiv="Content-Security-Policy"');
    for (const tag of ['<link rel="stylesheet"', '<script', '<link rel="manifest"']) {
      expect(meta).toBeLessThan(PAGE.indexOf(tag));
    }
  });

  it('is met by the page: no inline script to run, no event handler attribute, no outside file', () => {
    const scripts = [...PAGE.matchAll(/<script\b([^>]*)>/gi)].map((match) => match[1]);
    for (const attributes of scripts) {
      // A data block (JSON-LD) is not run; any other script is a file of the site.
      expect(attributes.includes('type="application/ld+json"') || /\ssrc="\//.test(attributes)).toBe(true);
    }
    expect(PAGE).not.toMatch(/\son[a-z]+\s*=/i);
    expect(PAGE).not.toMatch(/<link\s+rel="(?:stylesheet|preload|modulepreload|icon)"\s+[^>]*href="https?:/i);
    expect(PAGE).not.toMatch(/<(?:script|img|iframe)\b[^>]*\ssrc="https?:/i);
  });

  it('is the same on every language page', () => {
    for (const code of Object.keys(LANGUAGES).filter((language) => language !== 'en')) {
      expect(policy(translatePage(PAGE, code as Exclude<Language, 'en'>))).toEqual(csp);
    }
  });
});
