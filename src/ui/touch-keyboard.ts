import type { CpcKey } from '../cpc/keyboard';
import { t } from '../i18n/i18n';
import type { KeyboardInput } from '../input';
import { make } from './dom';
import { renderIcons } from './icons';
import { touchRows, type TouchKey, type TouchPanel } from './touch-layout';
import { MODIFIER_KEYS, TouchKeys } from './touch-keys';

/** The source under which the on-screen keyboard holds its keys in KeyboardInput. */
const SOURCE = 'touch';

/**
 * The CPC keyboard on a touch screen, under the monitor and inside the area
 * that goes fullscreen, so that a phone can type and play. Its keys are not
 * focusable and a touch does not move the focus: the CPC screen keeps it.
 */
export class TouchKeyboard {
  private readonly keys: TouchKeys;
  private panel: TouchPanel = 'keys';
  private open = false;
  /** The modifier keys on show, lit while latched. */
  private modifierButtons = new Map<CpcKey, HTMLElement>();

  constructor(
    private readonly root: HTMLElement,
    input: KeyboardInput,
    private readonly toggles: readonly HTMLElement[],
  ) {
    this.keys = new TouchKeys((keys) => {
      input.setExternal(SOURCE, keys);
      this.showLatched();
    });
    for (const toggle of toggles) {
      toggle.addEventListener('click', () => {
        this.show(!this.open);
      });
    }
    this.render();
  }

  /** One emulated frame has passed. */
  tick(): void {
    this.keys.tick();
  }

  private show(on: boolean): void {
    this.open = on;
    this.root.hidden = !on;
    if (!on) this.keys.releaseAll();
    for (const toggle of this.toggles) toggle.setAttribute('aria-pressed', String(on));
  }

  private render(): void {
    this.keys.releaseAll();
    this.modifierButtons = new Map();
    this.root.replaceChildren(
      ...touchRows(this.panel).map((row) => {
        const line = make('div', 'touch-row');
        line.append(...row.map((key) => this.button(key)));
        return line;
      }),
    );
    this.root.dataset.panel = this.panel;
  }

  private button(key: TouchKey): HTMLElement {
    const button = make('button', 'touch-key', undefined, { type: 'button', tabindex: -1 });
    button.style.flexGrow = String(key.width ?? 1);
    if (key.shifted !== undefined) button.append(make('small', '', key.shifted));
    if (key.icon) {
      button.append(make('span', 'icon', undefined, { 'data-icon': key.icon }));
      renderIcons(button);
    } else button.append(make('span', key.label.length > 4 ? 'long' : '', key.label));
    if (key.name) button.setAttribute('aria-label', t(key.name));
    // No focus change and no mouse events after the touch: the CPC screen keeps the keys.
    button.addEventListener('pointerdown', (event) => {
      event.preventDefault();
    });
    const cpcKey = key.key;
    if (typeof cpcKey === 'string') {
      button.addEventListener('click', () => {
        this.panel = cpcKey;
        this.render();
      });
      return button;
    }
    if (MODIFIER_KEYS.has(cpcKey)) this.modifierButtons.set(cpcKey, button);
    // A touch stays with the key it went down on (implicit pointer capture), a mouse only when captured:
    // the pointerup then comes here even when the pointer was dragged off the key.
    button.addEventListener('pointerdown', (event) => {
      button.setPointerCapture(event.pointerId);
      button.classList.add('down');
      this.keys.press(event.pointerId, cpcKey);
    });
    const lift = (event: PointerEvent): void => {
      button.classList.remove('down');
      this.keys.release(event.pointerId);
    };
    button.addEventListener('pointerup', lift);
    button.addEventListener('pointercancel', lift);
    // The capture also ends when the button leaves the page (the panel redrawn): the key is let go then.
    button.addEventListener('lostpointercapture', lift);
    return button;
  }

  private showLatched(): void {
    for (const [key, button] of this.modifierButtons) {
      button.classList.toggle('latched', this.keys.latched.has(key));
    }
  }
}
