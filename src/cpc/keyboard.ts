/**
 * Keys of the CPC keyboard, numbered as in the firmware: line * 8 + bit in
 * the 10 x 8 keyboard matrix. Line 9 also carries the first joystick.
 */
export const enum CpcKey {
  CursorUp = 0,
  CursorRight = 1,
  CursorDown = 2,
  F9 = 3,
  F6 = 4,
  F3 = 5,
  Enter = 6,
  FDot = 7,
  CursorLeft = 8,
  Copy = 9,
  F7 = 10,
  F8 = 11,
  F5 = 12,
  F1 = 13,
  F2 = 14,
  F0 = 15,
  Clr = 16,
  BracketLeft = 17,
  Return = 18,
  BracketRight = 19,
  F4 = 20,
  Shift = 21,
  Backslash = 22,
  Control = 23,
  Caret = 24,
  Minus = 25,
  At = 26,
  P = 27,
  Semicolon = 28,
  Colon = 29,
  Slash = 30,
  Dot = 31,
  K0 = 32,
  K9 = 33,
  O = 34,
  I = 35,
  L = 36,
  K = 37,
  M = 38,
  Comma = 39,
  K8 = 40,
  K7 = 41,
  U = 42,
  Y = 43,
  H = 44,
  J = 45,
  N = 46,
  Space = 47,
  K6 = 48,
  K5 = 49,
  R = 50,
  T = 51,
  G = 52,
  F = 53,
  B = 54,
  V = 55,
  K4 = 56,
  K3 = 57,
  E = 58,
  W = 59,
  S = 60,
  D = 61,
  C = 62,
  X = 63,
  K1 = 64,
  K2 = 65,
  Esc = 66,
  Q = 67,
  Tab = 68,
  A = 69,
  CapsLock = 70,
  Z = 71,
  JoyUp = 72,
  JoyDown = 73,
  JoyLeft = 74,
  JoyRight = 75,
  JoyFire2 = 76,
  JoyFire1 = 77,
  Del = 79,
}

/** The keyboard matrix as the PSG reads it: one byte per line, a 0 bit for each key held down. */
export class KeyboardMatrix {
  private readonly lines = new Uint8Array(16).fill(0xff);

  press(key: CpcKey): void {
    this.lines[key >> 3] &= ~(1 << (key & 7));
  }
  release(key: CpcKey): void {
    this.lines[key >> 3] |= 1 << (key & 7);
  }
  releaseAll(): void {
    this.lines.fill(0xff);
  }
  read(line: number): number {
    return this.lines[line & 0x0f];
  }
}

/** Characters produced by each CPC key (UK layout): [unshifted, shifted]. */
const CHAR_KEYS: readonly (readonly [CpcKey, string, string])[] = [
  [CpcKey.Caret, '^', '£'],
  [CpcKey.Minus, '-', '='],
  [CpcKey.At, '@', '|'],
  [CpcKey.Semicolon, ';', '+'],
  [CpcKey.Colon, ':', '*'],
  [CpcKey.Slash, '/', '?'],
  [CpcKey.Dot, '.', '>'],
  [CpcKey.Comma, ',', '<'],
  [CpcKey.BracketLeft, '[', '{'],
  [CpcKey.BracketRight, ']', '}'],
  [CpcKey.Backslash, '\\', '`'],
  [CpcKey.Space, ' ', ' '],
  [CpcKey.K0, '0', '_'],
  [CpcKey.K1, '1', '!'],
  [CpcKey.K2, '2', '"'],
  [CpcKey.K3, '3', '#'],
  [CpcKey.K4, '4', '$'],
  [CpcKey.K5, '5', '%'],
  [CpcKey.K6, '6', '&'],
  [CpcKey.K7, '7', "'"],
  [CpcKey.K8, '8', '('],
  [CpcKey.K9, '9', ')'],
];
const LETTERS: Partial<Record<string, CpcKey>> = {
  A: CpcKey.A,
  B: CpcKey.B,
  C: CpcKey.C,
  D: CpcKey.D,
  E: CpcKey.E,
  F: CpcKey.F,
  G: CpcKey.G,
  H: CpcKey.H,
  I: CpcKey.I,
  J: CpcKey.J,
  K: CpcKey.K,
  L: CpcKey.L,
  M: CpcKey.M,
  N: CpcKey.N,
  O: CpcKey.O,
  P: CpcKey.P,
  Q: CpcKey.Q,
  R: CpcKey.R,
  S: CpcKey.S,
  T: CpcKey.T,
  U: CpcKey.U,
  V: CpcKey.V,
  W: CpcKey.W,
  X: CpcKey.X,
  Y: CpcKey.Y,
  Z: CpcKey.Z,
};

/** A CPC key together with the SHIFT state needed to get a given character. */
export interface KeyStroke {
  readonly key: CpcKey;
  readonly shift: boolean;
}

/** Maps a typed character to the CPC keystroke that produces it. */
export function charToCpc(ch: string): KeyStroke | undefined {
  const letter = LETTERS[ch.toUpperCase()];
  if (letter !== undefined) return { key: letter, shift: ch !== ch.toLowerCase() };
  for (const [key, plain, shifted] of CHAR_KEYS) {
    if (ch === plain) return { key, shift: false };
    if (ch === shifted) return { key, shift: true };
  }
  return undefined;
}

/** Non-printable keys mapped by KeyboardEvent.code. */
export const SPECIAL_KEYS: Partial<Record<string, CpcKey>> = {
  Enter: CpcKey.Return,
  NumpadEnter: CpcKey.Enter,
  Backspace: CpcKey.Del,
  Delete: CpcKey.Clr,
  Escape: CpcKey.Esc,
  Tab: CpcKey.Tab,
  CapsLock: CpcKey.CapsLock,
  ShiftLeft: CpcKey.Shift,
  ShiftRight: CpcKey.Shift,
  ControlLeft: CpcKey.Control,
  ControlRight: CpcKey.Control,
  AltLeft: CpcKey.Copy,
  AltRight: CpcKey.Copy,
  ArrowUp: CpcKey.CursorUp,
  ArrowDown: CpcKey.CursorDown,
  ArrowLeft: CpcKey.CursorLeft,
  ArrowRight: CpcKey.CursorRight,
  Numpad0: CpcKey.F0,
  Numpad1: CpcKey.F1,
  Numpad2: CpcKey.F2,
  Numpad3: CpcKey.F3,
  Numpad4: CpcKey.F4,
  Numpad5: CpcKey.F5,
  Numpad6: CpcKey.F6,
  Numpad7: CpcKey.F7,
  Numpad8: CpcKey.F8,
  Numpad9: CpcKey.F9,
  NumpadDecimal: CpcKey.FDot,
};
