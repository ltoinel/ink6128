import { CpcKey } from './cpc/keyboard';

/**
 * Joystick 0 of the CPC sits on line 9 of the keyboard matrix: pressing a
 * direction or a fire button is the same as pressing a key.
 */

/** Keyboard keys (by physical position) that act as the joystick in joystick mode. */
export const JOYSTICK_KEYS: Partial<Record<string, CpcKey>> = {
  ArrowUp: CpcKey.JoyUp,
  ArrowDown: CpcKey.JoyDown,
  ArrowLeft: CpcKey.JoyLeft,
  ArrowRight: CpcKey.JoyRight,
  KeyX: CpcKey.JoyFire1,
  KeyZ: CpcKey.JoyFire2,
};

/** An analog stick must be pushed this far to count as a direction. */
const AXIS_THRESHOLD = 0.5;

/** Buttons of the "standard" Gamepad API layout. */
const BUTTON = { a: 0, b: 1, x: 2, y: 3, up: 12, down: 13, left: 14, right: 15 } as const;

export interface GamepadLike {
  readonly buttons: readonly { readonly pressed: boolean }[];
  readonly axes: readonly number[];
}

/** The joystick keys pressed by a gamepad: D-pad or left stick, A/Y fire 1, B/X fire 2. */
export function gamepadKeys(pad: GamepadLike): CpcKey[] {
  const pressed = (button: number): boolean => pad.buttons[button]?.pressed ?? false;
  const [x = 0, y = 0] = pad.axes;
  const keys: CpcKey[] = [];
  if (pressed(BUTTON.up) || y < -AXIS_THRESHOLD) keys.push(CpcKey.JoyUp);
  if (pressed(BUTTON.down) || y > AXIS_THRESHOLD) keys.push(CpcKey.JoyDown);
  if (pressed(BUTTON.left) || x < -AXIS_THRESHOLD) keys.push(CpcKey.JoyLeft);
  if (pressed(BUTTON.right) || x > AXIS_THRESHOLD) keys.push(CpcKey.JoyRight);
  if (pressed(BUTTON.a) || pressed(BUTTON.y)) keys.push(CpcKey.JoyFire1);
  if (pressed(BUTTON.b) || pressed(BUTTON.x)) keys.push(CpcKey.JoyFire2);
  return keys;
}
