import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { tabAfterKey } from '../src/ui/tab-keys';

const html = readFileSync('index.html', 'utf8');
const css = readFileSync('src/style.css', 'utf8');

describe('the keys of the tab bar under the screen', () => {
  it('moves to the next or previous tab with the arrows, wrapping round', () => {
    expect(tabAfterKey('ArrowRight', 0, 5)).toBe(1);
    expect(tabAfterKey('ArrowRight', 4, 5)).toBe(0);
    expect(tabAfterKey('ArrowLeft', 0, 5)).toBe(4);
    expect(tabAfterKey('ArrowLeft', 3, 5)).toBe(2);
  });

  it('goes to the first and the last tab with Home and End', () => {
    expect(tabAfterKey('Home', 3, 5)).toBe(0);
    expect(tabAfterKey('End', 1, 5)).toBe(4);
  });

  it('leaves the other keys alone, and copes with no tab selected or none shown', () => {
    expect(tabAfterKey('Enter', 1, 5)).toBeUndefined();
    expect(tabAfterKey('ArrowDown', 1, 5)).toBeUndefined();
    expect(tabAfterKey('ArrowRight', -1, 5)).toBe(1);
    expect(tabAfterKey('ArrowRight', 0, 0)).toBeUndefined();
  });
});

describe('the page for screen readers and keyboards', () => {
  it('starts with a link that skips to the main content', () => {
    const body = html.slice(html.indexOf('<body>'));
    const first = /<(a|button|select|input|canvas)\b[^>]*>/.exec(body)?.[0] ?? '';
    expect(first).toContain('class="skip-link"');
    expect(first).toContain('href="#main"');
    expect(html).toMatch(/<main id="main" tabindex="-1">/);
  });

  it('names and describes the CPC screen, and says that it takes the keys', () => {
    const canvas = /<canvas[\s\S]*?>/.exec(html)?.[0] ?? '';
    expect(canvas).toContain('role="application"');
    expect(canvas).toMatch(/aria-label="[^"]+"/);
    const described = /aria-describedby="([^"]+)"/.exec(canvas)?.[1];
    expect(html).toContain(`id="${described ?? '?'}"`);
  });

  it('announces status messages from a live region outside the screens', () => {
    const region = /<p id="status-announcer"[^>]*>/.exec(html)?.[0] ?? '';
    expect(region).toContain('role="status"');
    expect(html.indexOf('id="status-announcer"')).toBeLessThan(html.indexOf('<main'));
    // The drive panels are not one big live region: switching tabs would read a whole panel.
    expect(html).not.toMatch(/class="drives"[^>]*aria-live/);
  });

  it('gives every image a text alternative', () => {
    for (const image of html.match(/<img\b[^>]*>/g) ?? []) expect(image).toMatch(/\salt="/);
  });

  it('shows the keyboard focus, and respects reduced motion and forced colours', () => {
    expect(css).toMatch(/:focus-visible \{\s*outline: 3px solid var\(--accent\)/);
    expect(css).toMatch(/#screen:focus-visible \{/);
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('@media (forced-colors: active)');
  });
});
