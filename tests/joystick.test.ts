import { describe, expect, it } from 'vitest';
import { CpcKey } from '../src/cpc/keyboard';
import { gamepadKeys, type GamepadLike } from '../src/joystick';

const pad = (pressed: number[], axes: number[] = [0, 0]): GamepadLike => ({
  buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i) })),
  axes,
});

describe('gamepad mapping', () => {
  it('maps the D-pad and the face buttons', () => {
    expect(gamepadKeys(pad([12, 15, 0]))).toEqual([CpcKey.JoyUp, CpcKey.JoyRight, CpcKey.JoyFire1]);
    expect(gamepadKeys(pad([13, 14, 1]))).toEqual([CpcKey.JoyDown, CpcKey.JoyLeft, CpcKey.JoyFire2]);
    expect(gamepadKeys(pad([2, 3]))).toEqual([CpcKey.JoyFire1, CpcKey.JoyFire2]);
  });

  it('maps the left stick past a dead zone', () => {
    expect(gamepadKeys(pad([], [-0.9, 0.8]))).toEqual([CpcKey.JoyDown, CpcKey.JoyLeft]);
    expect(gamepadKeys(pad([], [0.7, -0.6]))).toEqual([CpcKey.JoyUp, CpcKey.JoyRight]);
    expect(gamepadKeys(pad([], [0.3, -0.2]))).toEqual([]);
  });

  it('copes with pads that have few buttons or axes', () => {
    expect(gamepadKeys({ buttons: [{ pressed: true }], axes: [] })).toEqual([CpcKey.JoyFire1]);
  });
});
