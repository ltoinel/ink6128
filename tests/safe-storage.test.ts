import { describe, expect, it } from 'vitest';
import { loadMachineSounds, saveMachineSounds } from '../src/ui/machine-sounds';
import { SafeStorage, settings as pageSettings, type SettingStore } from '../src/ui/safe-storage';

/** A localStorage that works. */
function working(): SettingStore & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
}

const blocked = (): SettingStore => {
  // What a browser that blocks site storage does on any use of localStorage.
  throw new DOMException('The operation is insecure.', 'SecurityError');
};

describe('the page settings kept in the browser', () => {
  it('reads and writes localStorage when the browser allows it', () => {
    const local = working();
    local.values.set('ink6128-lang', 'fr');
    const settings = new SafeStorage(() => local);
    expect(settings.getItem('ink6128-lang')).toBe('fr');
    expect(settings.getItem('missing')).toBeNull();
    expect(settings.setItem('ink6128-tab', 'tape')).toBe(true);
    expect(local.values.get('ink6128-tab')).toBe('tape');
  });

  it('starts with nothing, and keeps the visit going, when storage is blocked', () => {
    const settings = new SafeStorage(blocked);
    expect(settings.getItem('ink6128-lang')).toBeNull();
    expect(settings.setItem('ink6128-lang', 'de')).toBe(false);
    // The setting holds for the rest of the visit, from memory.
    expect(settings.getItem('ink6128-lang')).toBe('de');
    expect(loadMachineSounds(settings)).toBe(true);
    saveMachineSounds(settings, false);
    expect(loadMachineSounds(settings)).toBe(false);
  });

  it('reports a write refused for lack of room, and still reads it back this visit', () => {
    const local = working();
    local.setItem = () => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    };
    local.values.set('ink6128-basic-draft', 'old draft');
    const settings = new SafeStorage(() => local);
    expect(settings.setItem('ink6128-basic-draft', 'a very long listing')).toBe(false);
    expect(settings.getItem('ink6128-basic-draft')).toBe('a very long listing');
    expect(local.values.get('ink6128-basic-draft')).toBe('old draft');
  });

  it('reads a value another tab wrote, as long as this visit did not write it', () => {
    const local = working();
    const settings = new SafeStorage(() => local);
    local.values.set('ink6128-filter', 'sharp');
    expect(settings.getItem('ink6128-filter')).toBe('sharp');
  });

  it('never throws in the page, even with no localStorage at all', () => {
    // Node has no localStorage unless asked to: like a browser that removed it.
    const hadStorage = 'localStorage' in globalThis;
    if (!hadStorage) expect(pageSettings.getItem('ink6128-test')).toBeNull();
    expect(() => pageSettings.setItem('ink6128-test', 'on')).not.toThrow();
    expect(pageSettings.getItem('ink6128-test')).toBe('on');
  });
});
