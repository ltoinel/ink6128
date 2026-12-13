import { beforeEach, describe, expect, it } from 'vitest';
import { CpcKey } from '../src/cpc/keyboard';
import { JOYSTICK_ROWS, KEY_ROWS, touchRows, type TouchKey } from '../src/ui/touch-layout';
import { MIN_HOLD_FRAMES, TouchKeys } from '../src/ui/touch-keys';
import { en } from '../src/i18n/en';

describe('the keys held on the touch keyboard', () => {
  let sent: (readonly CpcKey[])[];
  let keys: TouchKeys;
  const last = (): readonly CpcKey[] => sent.at(-1) ?? [];
  const frames = (count: number): void => {
    for (let i = 0; i < count; i++) keys.tick();
  };

  beforeEach(() => {
    sent = [];
    keys = new TouchKeys((held) => sent.push(held));
  });

  it('holds a key for as long as the finger stays on it', () => {
    keys.press(1, CpcKey.CursorLeft);
    expect(last()).toEqual([CpcKey.CursorLeft]);
    frames(20);
    expect(last()).toEqual([CpcKey.CursorLeft]);
    keys.release(1);
    expect(last()).toEqual([]);
  });

  it('keeps a quick tap down long enough for the firmware to see it', () => {
    keys.press(1, CpcKey.A);
    keys.release(1);
    expect(last()).toEqual([CpcKey.A]);
    frames(MIN_HOLD_FRAMES - 1);
    expect(last()).toEqual([CpcKey.A]);
    frames(1);
    expect(last()).toEqual([]);
  });

  it('holds keys under several fingers, such as a direction and fire', () => {
    keys.press(1, CpcKey.JoyRight);
    keys.press(2, CpcKey.JoyFire1);
    expect(last()).toEqual([CpcKey.JoyRight, CpcKey.JoyFire1]);
    frames(MIN_HOLD_FRAMES);
    keys.release(1);
    expect(last()).toEqual([CpcKey.JoyFire1]);
  });

  it('ignores a finger it did not see go down', () => {
    keys.release(7);
    expect(sent).toEqual([]);
  });

  it('latches SHIFT for the next key, then lets it go', () => {
    keys.press(1, CpcKey.Shift);
    keys.release(1);
    expect(keys.latched.has(CpcKey.Shift)).toBe(true);
    expect(last()).toEqual([CpcKey.Shift]);
    keys.press(2, CpcKey.K2);
    expect(last()).toEqual([CpcKey.Shift, CpcKey.K2]);
    frames(MIN_HOLD_FRAMES);
    keys.release(2);
    expect(last()).toEqual([]);
    expect(keys.latched.size).toBe(0);
  });

  it('keeps SHIFT and CTRL together until the key typed with them is up', () => {
    keys.press(1, CpcKey.Control);
    keys.press(2, CpcKey.Shift);
    keys.press(3, CpcKey.Esc);
    keys.release(3);
    expect(last()).toEqual([CpcKey.Control, CpcKey.Shift, CpcKey.Esc]);
    frames(MIN_HOLD_FRAMES);
    expect(last()).toEqual([]);
  });

  it('unlatches a modifier tapped twice', () => {
    keys.press(1, CpcKey.Shift);
    keys.press(1, CpcKey.Shift);
    expect(keys.latched.size).toBe(0);
    expect(last()).toEqual([]);
  });

  it('lifts every key and latch when the keyboard is hidden', () => {
    keys.press(1, CpcKey.Shift);
    keys.press(2, CpcKey.A);
    keys.releaseAll();
    expect(last()).toEqual([]);
    expect(keys.latched.size).toBe(0);
    frames(MIN_HOLD_FRAMES);
    expect(last()).toEqual([]);
  });
});

describe('the layout of the touch keyboard', () => {
  const all = (rows: readonly (readonly TouchKey[])[]): TouchKey[] => rows.flat();
  const cpcKeys = (rows: readonly (readonly TouchKey[])[]): unknown[] =>
    all(rows)
      .map((key) => key.key)
      .filter((key) => typeof key === 'number');

  it('offers what typing RUN"GAME needs, and the keys games ask for', () => {
    const keys = cpcKeys(KEY_ROWS);
    for (const needed of [
      CpcKey.R,
      CpcKey.U,
      CpcKey.N,
      CpcKey.K2,
      CpcKey.Shift,
      CpcKey.Return,
      CpcKey.Control,
      CpcKey.Esc,
      CpcKey.Del,
      CpcKey.Copy,
      CpcKey.Space,
      CpcKey.Colon,
      CpcKey.CursorUp,
      CpcKey.CursorDown,
      CpcKey.CursorLeft,
      CpcKey.CursorRight,
    ]) {
      expect(keys).toContain(needed);
    }
    expect(all(KEY_ROWS).find((key) => key.key === CpcKey.K2)?.shifted).toBe('"');
  });

  it('puts the 26 letters on the keyboard face, each once', () => {
    const letters = all(KEY_ROWS).filter((key) => /^[A-Z]$/.test(key.label));
    expect(letters).toHaveLength(26);
    expect(new Set(letters.map((key) => key.key)).size).toBe(26);
  });

  it('has the joystick with both fire buttons, SPACE and RETURN in one row', () => {
    expect(JOYSTICK_ROWS).toHaveLength(1);
    const keys = cpcKeys(JOYSTICK_ROWS);
    for (const needed of [
      CpcKey.JoyUp,
      CpcKey.JoyDown,
      CpcKey.JoyLeft,
      CpcKey.JoyRight,
      CpcKey.JoyFire1,
      CpcKey.JoyFire2,
      CpcKey.Space,
      CpcKey.Return,
    ]) {
      expect(keys).toContain(needed);
    }
  });

  it('switches between the two faces', () => {
    expect(touchRows('keys')).toBe(KEY_ROWS);
    expect(touchRows('joystick')).toBe(JOYSTICK_ROWS);
    expect(all(KEY_ROWS).some((key) => key.key === 'joystick')).toBe(true);
    expect(all(JOYSTICK_ROWS).some((key) => key.key === 'keys')).toBe(true);
  });

  it('names every key that shows a symbol, with a translated text', () => {
    for (const key of all([...KEY_ROWS, ...JOYSTICK_ROWS])) {
      if (/^[A-Z0-9 ]+$/.test(key.label) && typeof key.key === 'number') continue;
      if (key.shifted !== undefined) continue;
      expect(key.name, key.label).toBeDefined();
      if (key.name) expect(en[key.name]).toBeTruthy();
    }
  });
});
