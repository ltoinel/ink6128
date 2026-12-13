import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pageTexts } from '../scripts/page-texts';
import { en } from '../src/i18n/en';
import { TRANSLATIONS } from '../src/i18n/i18n';
import { initialFilter, pauseFace, soundFace, soundOn } from '../src/ui/toolbar-labels';

const html = readFileSync('index.html', 'utf8');
const toolbar = /<nav class="actions"[\s\S]*?<\/nav>/.exec(html)?.[0] ?? '';
const buttons = toolbar.match(/<button[\s\S]*?<\/button>/g) ?? [];

describe('the machine toolbar', () => {
  it('shows icons only: no text label in any button', () => {
    expect(buttons).toHaveLength(8);
    for (const button of buttons) {
      expect(button).not.toMatch(/class="label"|class="visually-hidden"/);
      // Nothing but the icon between the tags.
      expect(button.replace(/<button[^>]*>|<\/button>|<span[^>]*><\/span>|\s/g, '')).toBe('');
    }
  });

  it('gives every button a name and a tooltip', () => {
    for (const button of buttons) {
      expect(button, button).toMatch(/aria-label="[^"]+"/);
      expect(button, button).toMatch(/title="[^"]+"/);
    }
  });

  it('shows the name in the tooltip, in every language, so the help can name the buttons', () => {
    const page = pageTexts(html);
    const marked = buttons
      .map((button) => ({
        name: /data-i18n-aria-label="([^"]+)"/.exec(button)?.[1],
        title: /data-i18n-title="([^"]+)"/.exec(button)?.[1],
      }))
      .filter((keys) => keys.name !== undefined && keys.title !== undefined);
    expect(marked).toHaveLength(5);
    for (const translation of [Object.fromEntries(page), ...Object.values(TRANSLATIONS)]) {
      for (const { name = '', title = '' } of marked) {
        const shown = translation[title] ?? '';
        expect(shown.toLowerCase(), shown).toContain((translation[name] ?? '?').toLowerCase());
      }
    }
  });
});

describe('the toolbar button names', () => {
  it('names Pause after what a press does, with its key in the tooltip', () => {
    expect(pauseFace(false)).toEqual({ icon: 'pause', name: 'toolbar.pause', key: 'F12' });
    expect(pauseFace(true)).toEqual({ icon: 'play', name: 'toolbar.resume', key: 'F12' });
  });

  it('keeps the name of the Sound toggle and tells its state in the tooltip', () => {
    const waiting = { running: false, muted: false, failed: false };
    expect(soundOn(waiting)).toBe(false);
    expect(soundFace(waiting)).toEqual({
      icon: 'sound-off',
      name: 'toolbar.sound',
      title: 'toolbar.sound.title',
    });

    const on = { running: true, muted: false, failed: false };
    expect(soundOn(on)).toBe(true);
    expect(soundFace(on)).toEqual({ icon: 'sound-on', name: 'toolbar.sound', title: 'toolbar.soundOn' });

    const muted = { running: true, muted: true, failed: false };
    expect(soundOn(muted)).toBe(false);
    expect(soundFace(muted)).toEqual({ icon: 'sound-off', name: 'toolbar.sound', title: 'toolbar.soundOff' });

    const failed = { running: false, muted: false, failed: true };
    expect(soundFace(failed)).toEqual({ icon: 'sound-off', name: 'toolbar.sound', title: 'toolbar.noSound' });
  });

  it('starts the page with the names the code gives in English', () => {
    expect(toolbar).toContain(`aria-label="${en['toolbar.pause']}" title="${en['toolbar.pause']} (F12)"`);
    expect(toolbar).toContain(`aria-label="${en['toolbar.sound']}"`);
    expect(toolbar).toContain(`title="${en['toolbar.sound.title']}"`);
    const filter = en['toolbar.filter'].replace('{name}', en['filter.crt']);
    expect(toolbar).toContain(`aria-label="${filter}" title="${filter}"`);
  });
});

describe('the display filter at start-up', () => {
  const all = ['crt', 'sharp', 'smooth'] as const;
  it('takes ?filter= first, then the one kept from the last visit, then the default', () => {
    expect(initialFilter('?filter=sharp', 'smooth', all, 'crt')).toBe('sharp');
    expect(initialFilter('', 'smooth', all, 'crt')).toBe('smooth');
    expect(initialFilter('', null, all, 'crt')).toBe('crt');
  });

  it('falls back to the default for a filter this browser cannot draw or that does not exist', () => {
    // Without WebGL there is no smoothing.
    expect(initialFilter('?filter=smooth', null, ['crt', 'sharp'], 'crt')).toBe('crt');
    expect(initialFilter('', 'sepia', all, 'crt')).toBe('crt');
  });
});
