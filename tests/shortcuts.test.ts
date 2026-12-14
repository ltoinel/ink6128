import { describe, expect, it, vi } from 'vitest';
import { KeyboardMatrix, SPECIAL_KEYS } from '../src/cpc/keyboard';
import { KeyboardInput } from '../src/input';
import { JOYSTICK_KEYS } from '../src/joystick';
import { dispatchShortcut, listenShortcuts, onShortcut, shortcutOf, SHORTCUTS } from '../src/ui/shortcuts';

const keyEvent = (code: string): { code: string; key: string; preventDefault: () => void } => ({
  code,
  key: code,
  preventDefault: vi.fn(),
});

describe('page shortcuts', () => {
  const codes = Object.values(SHORTCUTS);

  it('gives each shortcut its own key', () => {
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('uses no key the CPC keyboard or the joystick needs', () => {
    for (const code of codes) {
      expect(SPECIAL_KEYS[code], code).toBeUndefined();
      expect(JOYSTICK_KEYS[code], code).toBeUndefined();
    }
    const input = new KeyboardInput(new KeyboardMatrix());
    for (const joystickMode of [false, true]) {
      input.joystickMode = joystickMode;
      for (const code of codes) {
        const event = keyEvent(code);
        input.keyDown(event);
        expect(event.preventDefault, code).not.toHaveBeenCalled();
      }
    }
  });

  it('finds the shortcut of a key code', () => {
    expect(shortcutOf('F12')).toBe('pause');
    expect(shortcutOf('KeyA')).toBeUndefined();
  });

  it('runs the registered handler and takes the key', () => {
    const run = vi.fn();
    onShortcut('saveState', run);
    const event = keyEvent(SHORTCUTS.saveState);
    expect(dispatchShortcut(event)).toBe(true);
    expect(run).toHaveBeenCalledOnce();
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it('runs a toggle once while its key is held, and steps again on each repeat', () => {
    const pause = vi.fn();
    const step = vi.fn();
    onShortcut('pause', pause);
    onShortcut('debugStep', step);
    const repeat = { ...keyEvent(SHORTCUTS.pause), repeat: true };
    expect(dispatchShortcut(keyEvent(SHORTCUTS.pause))).toBe(true);
    expect(dispatchShortcut(repeat)).toBe(true);
    expect(repeat.preventDefault).toHaveBeenCalled();
    expect(pause).toHaveBeenCalledOnce();
    dispatchShortcut(keyEvent(SHORTCUTS.debugStep));
    dispatchShortcut({ ...keyEvent(SHORTCUTS.debugStep), repeat: true });
    expect(step).toHaveBeenCalledTimes(2);
  });

  it('listens to key presses on a target', () => {
    const run = vi.fn();
    onShortcut('loadState', run);
    const target = new EventTarget();
    listenShortcuts(target);
    const event = Object.assign(new Event('keydown', { cancelable: true }), { code: SHORTCUTS.loadState });
    target.dispatchEvent(event);
    expect(run).toHaveBeenCalledOnce();
    expect(event.defaultPrevented).toBe(true);
  });

  it('leaves the key alone when the shortcut does not apply or is not bound', () => {
    const run = vi.fn();
    onShortcut('debugStep', run, () => false);
    const disabled = keyEvent(SHORTCUTS.debugStep);
    expect(dispatchShortcut(disabled)).toBe(false);
    expect(disabled.preventDefault).not.toHaveBeenCalled();
    expect(dispatchShortcut(keyEvent('KeyA'))).toBe(false);
    expect(dispatchShortcut(keyEvent(SHORTCUTS.debugOver))).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });
});
