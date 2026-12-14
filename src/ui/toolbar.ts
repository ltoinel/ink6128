import type { AudioOutput } from '../audio';
import type { Psg } from '../cpc/psg';
import { t } from '../i18n/i18n';
import type { KeyboardInput } from '../input';
import { byId } from './dom';
import { fullscreenAction, fullscreenWay, lockLandscape, unlockOrientation } from './fullscreen';
import { setIconButton } from './icons';
import { loadMachineSounds, saveMachineSounds } from './machine-sounds';
import { FILTERS, type Filter, type Renderer } from './renderer';
import { settings } from './safe-storage';
import { initialFilter, pauseFace, soundFace, soundOn } from './toolbar-labels';

/** The display filter is remembered between visits. */
const FILTER_KEY = 'ink6128-filter';

/** What the toolbar drives. */
export interface ToolbarDevices {
  readonly renderer: Renderer;
  readonly audio: AudioOutput;
  readonly psg: Psg;
  readonly input: KeyboardInput;
  /** The canvas, given the focus back after a click. */
  readonly screen: HTMLElement;
  /** What goes full screen: the monitor and the touch keyboard under it. */
  readonly fullscreenArea: HTMLElement;
}

/** The document as older Safari, with only the prefixed fullscreen, shows it. */
interface WebkitDocument {
  readonly webkitFullscreenElement?: Element | null;
  readonly webkitExitFullscreen?: () => void;
}

/** What the toolbar asks of the emulator. */
export interface ToolbarHost {
  readonly paused: boolean;
  togglePause(): void;
  reset(): void;
  flash(text: string): void;
}

/** The buttons over the screen: pause, reset, full screen, sound, joystick, display filter. */
export class Toolbar {
  private readonly pauseButton = byId('btn-pause');
  private readonly soundButton = byId('btn-sound');
  private readonly machineSoundsButton = byId('btn-machine-sounds');
  private readonly filterButton = byId('btn-filter');
  private readonly joystickButton = byId('btn-joystick');
  private readonly crtOverlay = byId('crt');
  private readonly fullscreenExitButton = byId('btn-fullscreen-exit');
  /** The browser refused to start audio. */
  private soundFailed = false;

  constructor(
    private readonly devices: ToolbarDevices,
    private readonly host: ToolbarHost,
  ) {
    // ?filter=sharp in the URL overrides the remembered choice.
    devices.renderer.filter = initialFilter(
      location.search,
      settings.getItem(FILTER_KEY),
      this.filters(),
      'crt',
    );
    devices.audio.machineSounds = loadMachineSounds(settings);
    this.showPause();
    this.showSound();
    this.showMachineSounds();
    this.showFilter();
    this.bind();
  }

  private bind(): void {
    this.pauseButton.addEventListener('click', (event) => {
      this.host.togglePause();
      this.backToScreen(event);
    });
    byId('btn-reset').addEventListener('click', (event) => {
      this.host.reset();
      this.backToScreen(event);
    });
    byId('btn-fullscreen').addEventListener('click', () => {
      this.toggleFullscreen();
    });
    this.fullscreenExitButton.addEventListener('click', () => {
      this.toggleFullscreen();
    });
    // Escape leaves the page fullscreen as it leaves the browser's, which keeps the key from the CPC too.
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape' || !this.fillsPage) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        this.fillPage(false);
      },
      { capture: true },
    );
    for (const type of ['fullscreenchange', 'webkitfullscreenchange']) {
      document.addEventListener(type, () => {
        if (!this.browserFullscreen) unlockOrientation(screen.orientation);
      });
    }
    this.soundButton.addEventListener('click', (event) => {
      this.toggleMute();
      this.backToScreen(event);
    });
    this.machineSoundsButton.addEventListener('click', (event) => {
      this.toggleMachineSounds();
      this.backToScreen(event);
    });
    // Browsers only start audio after a user gesture: use the first one, and the next
    // ones after the browser suspended it (iOS in the background, a phone call).
    for (const type of ['pointerdown', 'keydown'] as const) {
      window.addEventListener(type, () => {
        if (!this.soundFailed) this.enableSound();
      });
    }
    // Back on the page: try at once, a gesture may still be needed.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.devices.audio.started) this.enableSound();
    });
    this.devices.audio.onStateChange = () => {
      this.showSound();
    };
    this.joystickButton.addEventListener('click', (event) => {
      this.joystickButton.setAttribute('aria-pressed', String(this.toggleJoystick()));
      this.backToScreen(event);
    });
    this.filterButton.addEventListener('click', (event) => {
      this.nextFilter();
      this.backToScreen(event);
    });
  }

  private get browserFullscreen(): boolean {
    return (
      (document.fullscreenElement ?? (document as WebkitDocument).webkitFullscreenElement ?? null) !== null
    );
  }

  private get fillsPage(): boolean {
    return this.devices.fullscreenArea.classList.contains('fills-page');
  }

  /**
   * Fullscreen through the browser where it can show the monitor so. Safari on
   * iPhone cannot: there the monitor covers the page instead, with its own
   * button to leave (the toolbar is under it).
   */
  private toggleFullscreen(): void {
    const area = this.devices.fullscreenArea as HTMLElement & { webkitRequestFullscreen?: () => void };
    const action = fullscreenAction(
      { browser: this.browserFullscreen, page: this.fillsPage },
      fullscreenWay(area),
    );
    switch (action) {
      case 'leave-page':
        this.fillPage(false);
        break;
      case 'leave-browser':
        if (typeof document.exitFullscreen === 'function')
          void document.exitFullscreen().catch(() => undefined);
        else (document as WebkitDocument).webkitExitFullscreen?.();
        break;
      case 'enter-standard':
        area
          .requestFullscreen()
          .then(() => lockLandscape(screen.orientation))
          .catch((error: unknown) => {
            console.warn('Fullscreen refused', error);
            this.fillPage(true);
          });
        break;
      case 'enter-webkit':
        area.webkitRequestFullscreen?.();
        break;
      case 'enter-page':
        this.fillPage(true);
        break;
    }
  }

  /** The monitor covering the page, for browsers that cannot show it fullscreen. */
  private fillPage(on: boolean): void {
    this.devices.fullscreenArea.classList.toggle('fills-page', on);
    document.documentElement.classList.toggle('monitor-fills-page', on);
    this.devices.screen.focus();
  }

  /**
   * After a mouse click the CPC screen takes the focus back, so that typing
   * goes on reaching the CPC. Pressed from the keyboard (no pointer, detail 0),
   * the button keeps the focus: the keyboard user stays where they are.
   */
  private backToScreen(event: MouseEvent): void {
    if (event.detail > 0) this.devices.screen.focus();
  }

  showPause(): void {
    const face = pauseFace(this.host.paused);
    const name = t(face.name);
    setIconButton(this.pauseButton, face.icon, name, `${name} (${face.key})`);
  }

  /** Starts audio; must be called from a user gesture (browser autoplay policy). */
  private enableSound(): void {
    const { audio, psg } = this.devices;
    if (audio.running) return;
    audio
      .start()
      .then((sampleRate) => {
        psg.enableOutput(sampleRate);
        this.soundFailed = false;
        this.showSound();
      })
      .catch((error: unknown) => {
        console.warn('Audio unavailable', error);
        // A sound that played once is only suspended: the next gesture resumes it.
        // One that never started waits for the sound button, which tries again.
        this.soundFailed = !audio.started;
        this.showSound();
      });
  }

  private toggleMute(): void {
    const audio = this.devices.audio;
    if (!audio.running) {
      this.enableSound();
      return;
    }
    audio.muted = !audio.muted;
    this.showSound();
  }

  private showSound(): void {
    const { running, muted } = this.devices.audio;
    const state = { running, muted, failed: this.soundFailed };
    const face = soundFace(state);
    this.soundButton.setAttribute('aria-pressed', String(soundOn(state)));
    setIconButton(this.soundButton, face.icon, t(face.name), t(face.title ?? face.name));
  }

  /** Turns the disc drive and key click sounds on or off; the AY plays either way. */
  private toggleMachineSounds(): void {
    const audio = this.devices.audio;
    audio.machineSounds = !audio.machineSounds;
    saveMachineSounds(settings, audio.machineSounds);
    this.showMachineSounds();
    this.host.flash(t(audio.machineSounds ? 'flash.machineSoundsOn' : 'flash.machineSoundsOff'));
  }

  private showMachineSounds(): void {
    this.machineSoundsButton.setAttribute('aria-pressed', String(this.devices.audio.machineSounds));
  }

  /** Switches the arrows (and X/Z) between the cursor keys and the joystick. */
  private toggleJoystick(): boolean {
    const input = this.devices.input;
    input.joystickMode = !input.joystickMode;
    input.releaseAll();
    this.host.flash(t(input.joystickMode ? 'flash.joystickOn' : 'flash.joystickOff'));
    return input.joystickMode;
  }

  /** Cycles through the display filters: CRT, sharp pixels, smoothed edges. */
  private nextFilter(): void {
    const renderer = this.devices.renderer;
    const filters = this.filters();
    const next: Filter = filters[(filters.indexOf(renderer.filter) + 1) % filters.length];
    renderer.filter = next;
    settings.setItem(FILTER_KEY, next);
    this.showFilter();
  }

  /** Without WebGL, CRT is a CSS overlay and Smooth is not offered. */
  private filters(): readonly Filter[] {
    return this.devices.renderer.filtered ? FILTERS : FILTERS.filter((f) => f !== 'smooth');
  }

  private showFilter(): void {
    const renderer = this.devices.renderer;
    this.crtOverlay.hidden = renderer.filtered || renderer.filter !== 'crt';
    const name = t('toolbar.filter', { name: t(`filter.${renderer.filter}`) });
    setIconButton(this.filterButton, 'crt', name);
  }
}
