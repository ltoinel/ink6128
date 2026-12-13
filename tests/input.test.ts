import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CpcKey, KeyboardMatrix } from '../src/cpc/keyboard';
import { KeyboardInput, pageKeepsKey, type KeyEventLike } from '../src/input';

interface TestEvent extends KeyEventLike {
  prevented: boolean;
}

function event(code: string, key: string, extra: Partial<KeyEventLike> = {}): TestEvent {
  return {
    code,
    key,
    ...extra,
    prevented: false,
    preventDefault() {
      this.prevented = true;
    },
  };
}

describe('KeyboardInput', () => {
  let matrix: KeyboardMatrix;
  let input: KeyboardInput;

  const isDown = (key: CpcKey): boolean => ((matrix.read(key >> 3) >> (key & 7)) & 1) === 0;
  const ticks = (count: number): void => {
    for (let i = 0; i < count; i++) input.tick();
  };
  /** Presses and releases a host key within the same frame. */
  const tap = (code: string, key: string): void => {
    input.keyDown(event(code, key));
    input.keyUp(event(code, key));
  };
  /** Runs frames until the queue is empty, recording each distinct set of keys down. */
  const record = (keys: CpcKey[], frames = 60): string[] => {
    const seen: string[] = [];
    for (let i = 0; i < frames; i++) {
      input.tick();
      const down = keys.filter(isDown).join('+');
      if (down !== seen.at(-1)) seen.push(down);
    }
    return seen.filter((entry) => entry !== '');
  };

  beforeEach(() => {
    matrix = new KeyboardMatrix();
    input = new KeyboardInput(matrix);
  });

  it('presses the CPC key matching the typed character', () => {
    const down = event('KeyQ', 'a'); // AZERTY: the physical Q key types "a"
    input.keyDown(down);
    expect(isDown(CpcKey.A)).toBe(true);
    expect(isDown(CpcKey.Q)).toBe(false);
    expect(down.prevented).toBe(true);
  });

  it('releases a key held long enough as soon as the host key goes up', () => {
    input.keyDown(event('KeyA', 'a'));
    ticks(5);
    input.keyUp(event('KeyA', 'a'));
    expect(isDown(CpcKey.A)).toBe(false);
  });

  it('keeps a quick tap down long enough for the firmware to scan it', () => {
    tap('KeyA', 'a');
    expect(isDown(CpcKey.A)).toBe(true);
    ticks(2);
    expect(isDown(CpcKey.A)).toBe(true);
    ticks(1);
    expect(isDown(CpcKey.A)).toBe(false);
  });

  it('adds SHIFT when the CPC needs it but the host did not', () => {
    input.keyDown(event('Digit1', '!'));
    expect(isDown(CpcKey.K1)).toBe(true);
    expect(isDown(CpcKey.Shift)).toBe(true);
  });

  it('removes SHIFT when the host needs it but the CPC does not', () => {
    // AZERTY: digits are typed with Shift held.
    input.keyDown(event('ShiftLeft', 'Shift'));
    expect(isDown(CpcKey.Shift)).toBe(true);
    input.keyDown(event('Digit1', '1'));
    expect(isDown(CpcKey.K1)).toBe(true);
    expect(isDown(CpcKey.Shift)).toBe(false);
    input.keyUp(event('Digit1', '1'));
    ticks(3);
    expect(isDown(CpcKey.Shift)).toBe(true);
    input.keyUp(event('ShiftLeft', 'Shift'));
    expect(isDown(CpcKey.Shift)).toBe(false);
  });

  it('maps special keys by position', () => {
    input.keyDown(event('ArrowLeft', 'ArrowLeft'));
    input.keyDown(event('Backspace', 'Backspace'));
    expect(isDown(CpcKey.CursorLeft)).toBe(true);
    expect(isDown(CpcKey.Del)).toBe(true);
  });

  it('leaves unknown keys and browser shortcuts alone', () => {
    const f5 = event('F5', 'F5');
    const paste = event('KeyV', 'v', { ctrlKey: true });
    const command = event('KeyR', 'r', { metaKey: true });
    for (const e of [f5, paste, command]) input.keyDown(e);
    expect([f5.prevented, paste.prevented, command.prevented]).toEqual([false, false, false]);
    for (let line = 0; line < 10; line++) expect(matrix.read(line)).toBe(0xff);
  });

  it('ignores releases of keys it never pressed', () => {
    const up = event('F5', 'F5');
    input.keyUp(up);
    input.keyUp(event('KeyR', 'r', { metaKey: true }));
    expect(up.prevented).toBe(false);
  });

  it('ignores auto-repeat events from the host', () => {
    input.keyDown(event('KeyA', 'a'));
    ticks(10);
    input.keyDown(event('KeyA', 'a', { repeat: true }));
    input.keyUp(event('KeyA', 'a'));
    expect(isDown(CpcKey.A)).toBe(false);
  });

  it('queues keystrokes typed faster than the CPC can scan them', () => {
    tap('KeyA', 'a');
    tap('KeyB', 'b');
    tap('Enter', 'Enter');
    expect(input.pending).toBe(2);
    expect(isDown(CpcKey.B)).toBe(false);
    expect(record([CpcKey.A, CpcKey.B, CpcKey.Return])).toEqual([
      String(CpcKey.A),
      String(CpcKey.B),
      String(CpcKey.Return),
    ]);
    expect(input.pending).toBe(0);
  });

  it('releases the key between two identical queued characters', () => {
    input.typeText('aa');
    const frames: boolean[] = [];
    for (let i = 0; i < 12; i++) {
      input.tick();
      frames.push(isDown(CpcKey.A));
    }
    expect(frames.join(',')).toMatch(/^true(,true)+(,false)+(,true)+(,false)+$/);
  });

  it('does not queue raw keys, which must follow the host key exactly', () => {
    tap('KeyA', 'a');
    input.keyDown(event('ArrowUp', 'ArrowUp'));
    expect(isDown(CpcKey.CursorUp)).toBe(true);
    expect(input.pending).toBe(0);
  });

  it('types pasted text, with SHIFT and RETURN, skipping unknown characters', () => {
    input.typeText('Aé1\r\n');
    expect(input.pending).toBe(3);
    expect(record([CpcKey.Shift, CpcKey.A, CpcKey.K1, CpcKey.Return])).toEqual([
      `${CpcKey.Shift}+${CpcKey.A}`,
      String(CpcKey.K1),
      String(CpcKey.Return),
    ]);
  });

  it('pauses the queue while the user holds a key', () => {
    input.keyDown(event('ArrowUp', 'ArrowUp'));
    input.typeText('a');
    ticks(10);
    expect(isDown(CpcKey.A)).toBe(false);
    input.keyUp(event('ArrowUp', 'ArrowUp'));
    ticks(1);
    expect(isDown(CpcKey.A)).toBe(true);
  });

  it('releases everything on demand', () => {
    input.keyDown(event('ShiftLeft', 'Shift'));
    input.keyDown(event('KeyA', 'A'));
    input.releaseAll();
    for (let line = 0; line < 10; line++) expect(matrix.read(line)).toBe(0xff);
  });

  it('listens to DOM events and releases keys when focus is lost', () => {
    const target = new EventTarget();
    input.attach(target);
    const dispatch = (type: string, code: string, key: string): void => {
      target.dispatchEvent(Object.assign(new Event(type), { code, key }));
    };
    dispatch('keydown', 'KeyA', 'a');
    expect(isDown(CpcKey.A)).toBe(true);
    ticks(5);
    dispatch('keyup', 'KeyA', 'a');
    expect(isDown(CpcKey.A)).toBe(false);
    dispatch('keydown', 'KeyB', 'b');
    target.dispatchEvent(new Event('blur'));
    expect(isDown(CpcKey.B)).toBe(false);
  });

  it('leaves the keys typed in a text field of the page to that field', () => {
    for (const tagName of ['TEXTAREA', 'INPUT']) {
      const field = Object.assign(new EventTarget(), { tagName });
      input.attach(field);
      const preventDefault = vi.fn();
      field.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyA', key: 'a', preventDefault }));
      expect(isDown(CpcKey.A)).toBe(false);
      expect(preventDefault).not.toHaveBeenCalled();
    }
  });

  it('leaves Tab, and the keys that press a focused control, to the page', () => {
    const typeOn = (target: object, code: string, key: string): boolean => {
      const element = Object.assign(new EventTarget(), target);
      input.attach(element);
      const preventDefault = vi.fn();
      element.dispatchEvent(Object.assign(new Event('keydown'), { code, key, preventDefault }));
      return preventDefault.mock.calls.length > 0;
    };
    const button = { tagName: 'BUTTON', getAttribute: () => null };
    const tab = { tagName: 'BUTTON', getAttribute: (name: string) => (name === 'role' ? 'tab' : null) };
    const canvas = { tagName: 'CANVAS' };
    // Tab moves the focus wherever it is, the CPC screen included: no keyboard trap.
    expect(typeOn(button, 'Tab', 'Tab')).toBe(false);
    expect(typeOn(canvas, 'Tab', 'Tab')).toBe(false);
    expect(isDown(CpcKey.Tab)).toBe(false);
    // Enter and Space press a focused button or link.
    expect(typeOn(button, 'Enter', 'Enter')).toBe(false);
    expect(typeOn({ tagName: 'A' }, 'Space', ' ')).toBe(false);
    expect(isDown(CpcKey.Return)).toBe(false);
    expect(isDown(CpcKey.Space)).toBe(false);
    // The arrows move along a tab bar, but drive the CPC from any other button.
    expect(typeOn(tab, 'ArrowRight', 'ArrowRight')).toBe(false);
    expect(isDown(CpcKey.CursorRight)).toBe(false);
    expect(typeOn(button, 'ArrowLeft', 'ArrowLeft')).toBe(true);
    expect(isDown(CpcKey.CursorLeft)).toBe(true);
    // On the CPC screen, or with nothing focused, every other key goes to the CPC.
    expect(typeOn(canvas, 'Enter', 'Enter')).toBe(true);
    expect(isDown(CpcKey.Return)).toBe(true);
    expect(typeOn({ tagName: 'BODY' }, 'Space', ' ')).toBe(true);
  });

  it('leaves every key to an editable element', () => {
    expect(
      pageKeepsKey(Object.assign(new EventTarget(), { tagName: 'DIV', isContentEditable: true }), 'KeyA'),
    ).toBe(true);
    expect(pageKeepsKey(Object.assign(new EventTarget(), { tagName: 'SELECT' }), 'ArrowDown')).toBe(true);
    expect(pageKeepsKey(null, 'KeyA')).toBe(false);
  });

  it('drives joystick 0 with the arrows and X/Z in joystick mode', () => {
    input.keyDown(event('ArrowUp', 'ArrowUp'));
    expect(isDown(CpcKey.CursorUp)).toBe(true);
    input.keyUp(event('ArrowUp', 'ArrowUp'));
    ticks(5);
    input.joystickMode = true;
    input.keyDown(event('ArrowLeft', 'ArrowLeft'));
    input.keyDown(event('KeyX', 'x'));
    expect(isDown(CpcKey.JoyLeft)).toBe(true);
    expect(isDown(CpcKey.JoyFire1)).toBe(true);
    expect(isDown(CpcKey.CursorLeft)).toBe(false);
    input.keyDown(event('KeyA', 'a')); // other keys still type
    expect(isDown(CpcKey.A)).toBe(true);
  });

  it('merges the keys held by other devices, such as a gamepad', () => {
    input.setExternal('pad', [CpcKey.JoyUp, CpcKey.JoyFire2]);
    expect(isDown(CpcKey.JoyUp)).toBe(true);
    input.keyDown(event('KeyA', 'a'));
    expect(isDown(CpcKey.JoyFire2)).toBe(true);
    input.setExternal('pad', [CpcKey.JoyUp, CpcKey.JoyFire2]); // unchanged: no refresh needed
    input.setExternal('pad', []);
    expect(isDown(CpcKey.JoyUp)).toBe(false);
    expect(isDown(CpcKey.A)).toBe(true);
    input.setExternal('pad', [CpcKey.JoyDown]);
    input.releaseAll();
    expect(isDown(CpcKey.JoyDown)).toBe(false);
  });

  it('reports each keyboard key going down once, for the key clicks', () => {
    const pressed: CpcKey[] = [];
    input.onKeyPress = (key) => pressed.push(key);
    input.keyDown(event('KeyA', 'a'));
    input.keyDown(event('KeyA', 'a', { repeat: true })); // held: no new press
    input.keyDown(event('KeyB', 'B')); // a capital adds SHIFT
    expect(pressed).toEqual([CpcKey.A, CpcKey.B, CpcKey.Shift]);
    input.releaseAll();
    pressed.length = 0;
    input.typeText('aa');
    ticks(30);
    expect(pressed).toEqual([CpcKey.A, CpcKey.A]); // typed text clicks too, once a keystroke
  });

  it('makes no key click for the joystick, from the keyboard or a gamepad', () => {
    const pressed: CpcKey[] = [];
    input.onKeyPress = (key) => pressed.push(key);
    input.joystickMode = true;
    input.keyDown(event('KeyX', 'x'));
    input.setExternal('pad', [CpcKey.JoyUp]);
    expect(pressed).toEqual([]);
  });

  it('keeps the SHIFT held by the on-screen keyboard, and clicks its keys', () => {
    const pressed: CpcKey[] = [];
    input.onKeyPress = (key) => pressed.push(key);
    input.setExternal('touch', [CpcKey.Shift, CpcKey.K2]);
    expect(isDown(CpcKey.Shift)).toBe(true);
    expect(isDown(CpcKey.K2)).toBe(true);
    expect(pressed).toEqual([CpcKey.K2, CpcKey.Shift]);
    input.setExternal('touch', []);
    expect(isDown(CpcKey.Shift)).toBe(false);
  });
});
