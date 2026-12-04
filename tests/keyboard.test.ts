import { describe, expect, it } from 'vitest';
import { charToCpc, CpcKey, KeyboardMatrix, SPECIAL_KEYS } from '../src/cpc/keyboard';

describe('KeyboardMatrix', () => {
  it('reads every line high when no key is down', () => {
    const matrix = new KeyboardMatrix();
    for (let line = 0; line < 10; line++) expect(matrix.read(line)).toBe(0xff);
  });

  it('pulls the bit of a pressed key low on its line only', () => {
    const matrix = new KeyboardMatrix();
    matrix.press(CpcKey.Space); // line 5, bit 7
    expect(matrix.read(5)).toBe(0x7f);
    expect(matrix.read(4)).toBe(0xff);
    matrix.release(CpcKey.Space);
    expect(matrix.read(5)).toBe(0xff);
  });

  it('combines several keys of the same line', () => {
    const matrix = new KeyboardMatrix();
    matrix.press(CpcKey.CursorUp);
    matrix.press(CpcKey.CursorRight);
    expect(matrix.read(0)).toBe(0xfc);
    matrix.releaseAll();
    expect(matrix.read(0)).toBe(0xff);
  });
});

describe('charToCpc', () => {
  it.each([
    ['a', CpcKey.A, false],
    ['A', CpcKey.A, true],
    ['z', CpcKey.Z, false],
    ['1', CpcKey.K1, false],
    ['!', CpcKey.K1, true],
    ['"', CpcKey.K2, true],
    ['0', CpcKey.K0, false],
    ['_', CpcKey.K0, true],
    [' ', CpcKey.Space, false],
    ['*', CpcKey.Colon, true],
    ['=', CpcKey.Minus, true],
    ['£', CpcKey.Caret, true],
  ])('maps %j to its key and shift state', (ch, key, shift) => {
    expect(charToCpc(ch)).toEqual({ key, shift });
  });

  it('returns undefined for characters the CPC keyboard cannot type', () => {
    expect(charToCpc('é')).toBeUndefined();
    expect(charToCpc('€')).toBeUndefined();
    expect(charToCpc('')).toBeUndefined();
  });
});

describe('SPECIAL_KEYS', () => {
  it('maps the host editing keys to their CPC equivalents', () => {
    expect(SPECIAL_KEYS.Enter).toBe(CpcKey.Return);
    expect(SPECIAL_KEYS.Backspace).toBe(CpcKey.Del);
    expect(SPECIAL_KEYS.AltLeft).toBe(CpcKey.Copy);
    expect(SPECIAL_KEYS.KeyA).toBeUndefined();
  });
});
