import './style.css';
import { AudioOutput } from './audio';
import { Cpc, CPU_CLOCK, parseCrtcType, SCREEN_HEIGHT, SCREEN_WIDTH } from './cpc/cpc';
import { parseDsk, type DiskImage } from './disk/dsk';
import { bindBasicEditor } from './ui/basic-editor';
import { renderIcons, setButton } from './ui/icons';
import { createRenderer, FILTERS, type Filter, type Renderer } from './ui/renderer';
import { createDrives, type DrivePanel } from './ui/drives';
import { bindGames, launchGame, sharedGame, type GameHost, type GameListing } from './ui/games';
import { siteRoot, t } from './i18n/i18n';
import { bindLanguage, onLanguageChange } from './ui/translate-page';
import { bindSnapshots, type SnapshotControls } from './ui/snapshots';
import { TapePanel } from './ui/tape-panel';
import { DebuggerPanel } from './ui/debugger-panel';
import { Tabs } from './ui/tabs';
import { KeyboardInput } from './input';
import { gamepadKeys } from './joystick';

/** The ROMs, games and service worker sit at the site's root, also seen from /fr/ and the like. */
const ROOT = siteRoot(location.pathname);
const SYSTEM_ROM_URL = `${ROOT}roms/cpc6128.rom`;
const AMSDOS_ROM_URL = `${ROOT}roms/amsdos.rom`;
/** AMSDOS sits in expansion ROM slot 7, as in a real 6128. */
const AMSDOS_SLOT = 7;
/** Disk images published by the local server (see scripts/disk-server.ts). */
const DISK_INDEX_URL = `${ROOT}disk/index.json`;
/** Longest slice of time emulated in one go, so a background tab does not have to catch up. */
const MAX_FRAME_MS = 100;
const T_STATES_PER_MS = CPU_CLOCK / 1000;
const PAUSE_KEY = 'F12';

function element(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing element #${id}`);
  return found;
}

const canvas = element('screen') as HTMLCanvasElement;
const monitor = element('monitor');
const overlay = element('overlay');
const overlayText = element('overlay-text');
const led = element('status-led');
const statusText = element('status-text');
const statusSpeed = element('status-speed');
const pauseButton = element('btn-pause');
const filterButton = element('btn-filter');
const crtOverlay = element('crt');
/** The display filter is remembered between visits. */
const FILTER_KEY = 'ink6128-filter';
/** Frames from a reset to BASIC's prompt, after which typed keys are taken (1.5 s). */
const BOOT_FRAMES = 75;
const soundButton = element('btn-sound');

async function loadRom(url: string): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

/** Drives the emulator from requestAnimationFrame and paints its frame buffer. */
class Emulator {
  private readonly input: KeyboardInput;
  private readonly renderer: Renderer;
  private readonly audio = new AudioOutput();
  paused = false;
  /** The browser refused to start audio. */
  private soundFailed = false;
  private flashTimer: ReturnType<typeof setTimeout> | undefined;
  readonly drives: DrivePanel[];
  readonly snapshots: SnapshotControls;
  readonly tape: TapePanel;
  readonly debugger: DebuggerPanel;
  /** A command to type once the CPC has started (see boot). */
  private startup: { frames: number; command: string } | undefined;
  private lastTime = performance.now();
  /** Emulated and elapsed milliseconds since the speed display was last updated. */
  private emulatedMs = 0;
  private elapsedMs = 0;

  constructor(private readonly cpc: Cpc) {
    this.renderer = createRenderer(canvas, cpc.video.frameBuffer, SCREEN_WIDTH, SCREEN_HEIGHT);
    // ?filter=sharp in the URL overrides the remembered choice.
    const saved = new URLSearchParams(location.search).get('filter') ?? localStorage.getItem(FILTER_KEY);
    this.renderer.filter = this.filters().find((f) => f === saved) ?? 'crt';
    this.showFilter();
    this.input = new KeyboardInput(cpc.keyboard);
    this.input.attach(window);
    cpc.onFrame = () => {
      this.input.tick();
      if (this.startup && --this.startup.frames <= 0) {
        this.input.typeText(this.startup.command);
        this.startup = undefined;
      }
    };
    this.drives = createDrives(cpc, (text) => {
      this.typeText(text);
      canvas.focus();
    });
    this.tape = new TapePanel(element('tape'), cpc, (text) => {
      this.typeText(text);
      canvas.focus();
    });
    this.snapshots = bindSnapshots(cpc, element('states'), (text) => {
      this.flash(text);
    });
    this.debugger = new DebuggerPanel(element('debugger'), cpc, this);
  }

  /** Shows a short message in the status bar. */
  flash(text: string): void {
    statusText.textContent = text;
    clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => {
      this.showStatus();
    }, 2000);
  }

  /** Opens a file dropped or chosen by the user: a snapshot, or a disc for the given drive. */
  openFile(file: File, drive = 0): void {
    const name = file.name.toLowerCase();
    if (name.endsWith('.sna')) void this.snapshots.open(file);
    else if (name.endsWith('.cdt') || name.endsWith('.tzx')) void this.tape.insertFile(file);
    else void this.drives[drive].insertFile(file);
  }

  start(): void {
    this.showStatus();
    requestAnimationFrame(this.frame);
  }

  /** Starts audio; must be called from a user gesture (browser autoplay policy). */
  enableSound(): void {
    if (this.audio.running) return;
    this.audio
      .start()
      .then((sampleRate) => {
        this.cpc.psg.enableOutput(sampleRate);
        this.showSound();
      })
      .catch((error: unknown) => {
        console.warn('Audio unavailable', error);
        this.soundFailed = true;
        this.showSound();
      });
  }

  /** Cycles through the display filters: CRT, sharp pixels, smoothed edges. */
  nextFilter(): void {
    const filters = this.filters();
    const next: Filter = filters[(filters.indexOf(this.renderer.filter) + 1) % filters.length];
    this.renderer.filter = next;
    localStorage.setItem(FILTER_KEY, next);
    this.showFilter();
  }

  /** Without WebGL, CRT is a CSS overlay and Smooth is not offered. */
  private filters(): readonly Filter[] {
    return this.renderer.filtered ? FILTERS : FILTERS.filter((f) => f !== 'smooth');
  }

  private showFilter(): void {
    crtOverlay.hidden = this.renderer.filtered || this.renderer.filter !== 'crt';
    setButton(filterButton, 'crt', t(`filter.${this.renderer.filter}`));
  }

  /** Switches the arrows (and X/Z) between the cursor keys and the joystick. */
  toggleJoystick(): boolean {
    this.input.joystickMode = !this.input.joystickMode;
    this.input.releaseAll();
    this.flash(t(this.input.joystickMode ? 'flash.joystickOn' : 'flash.joystickOff'));
    return this.input.joystickMode;
  }

  /** Reads the first connected gamepad into joystick 0. */
  private pollGamepad(): void {
    const pad = navigator.getGamepads().find((p) => p !== null);
    this.input.setExternal('gamepad', pad ? gamepadKeys(pad) : []);
  }

  toggleMute(): void {
    if (!this.audio.running) {
      this.enableSound();
      return;
    }
    this.audio.muted = !this.audio.muted;
    this.showSound();
  }

  private showSound(): void {
    const on = this.audio.running && !this.audio.muted;
    soundButton.setAttribute('aria-pressed', String(on));
    const label = this.soundFailed ? 'toolbar.noSound' : on ? 'toolbar.soundOn' : 'toolbar.soundOff';
    setButton(soundButton, on ? 'sound-on' : 'sound-off', t(label));
  }

  togglePause(): void {
    this.setPaused(!this.paused);
  }

  setPaused(paused: boolean): void {
    if (paused === this.paused) return;
    this.paused = paused;
    this.showPause();
    this.showStatus();
    this.debugger.update();
  }

  private showPause(): void {
    setButton(
      pauseButton,
      this.paused ? 'play' : 'pause',
      t(this.paused ? 'toolbar.resume' : 'toolbar.pause'),
    );
  }

  /** Writes again every text set by the code, after a change of language. */
  showTexts(): void {
    this.showPause();
    this.showSound();
    this.showFilter();
    this.showStatus();
    for (const drive of this.drives) drive.refresh();
    this.tape.refresh();
    this.debugger.update();
  }

  reset(): void {
    this.input.releaseAll();
    this.cpc.reset();
    this.debugger.update();
    canvas.focus();
  }

  /** Restarts the CPC and types a command once BASIC is ready, e.g. RUN"GAME. */
  boot(command: string): void {
    this.reset();
    if (this.paused) this.togglePause();
    this.startup = { frames: BOOT_FRAMES, command: `${command}\n` };
  }

  typeText(text: string): void {
    this.input.typeText(text);
  }

  private drawnFrame = -1;

  private readonly frame = (now: number): void => {
    const elapsed = Math.min(now - this.lastTime, MAX_FRAME_MS);
    this.lastTime = now;
    if (!this.paused) {
      this.pollGamepad();
      this.cpc.run(Math.round(elapsed * T_STATES_PER_MS));
      this.emulatedMs += elapsed;
      this.audio.play(this.cpc.psg.takeSamples());
      this.tape.update();
      if (this.cpc.breakpointHit !== undefined) this.debugger.onBreak();
    }
    this.debugger.tick();
    this.elapsedMs += elapsed;
    if (this.elapsedMs >= 1000) this.showSpeed();
    // A new CPC frame is uploaded once; on 120 Hz screens every other draw only repaints.
    this.renderer.draw(this.cpc.frameCount !== this.drawnFrame);
    this.drawnFrame = this.cpc.frameCount;
    requestAnimationFrame(this.frame);
  };

  private showSpeed(): void {
    const percent = Math.round((this.emulatedMs / this.elapsedMs) * 100);
    statusSpeed.textContent = this.paused ? '' : `${percent}% · ${CPU_CLOCK / 1_000_000} MHz`;
    this.emulatedMs = this.elapsedMs = 0;
  }

  private showStatus(): void {
    led.className = `led ${this.paused ? 'paused' : 'on'}`;
    statusText.textContent = t(this.paused ? 'status.paused' : 'status.running');
  }
}

function bindControls(emulator: Emulator): Promise<GameListing[]> {
  pauseButton.addEventListener('click', () => {
    emulator.togglePause();
  });
  element('btn-reset').addEventListener('click', () => {
    emulator.reset();
  });
  element('btn-fullscreen').addEventListener('click', () => {
    monitor.requestFullscreen().catch((error: unknown) => {
      console.warn('Fullscreen refused', error);
    });
  });
  soundButton.addEventListener('click', () => {
    emulator.toggleMute();
  });
  // Browsers only start audio after a user gesture: use the first one.
  for (const type of ['pointerdown', 'keydown'] as const) {
    window.addEventListener(
      type,
      () => {
        emulator.enableSound();
      },
      { once: true },
    );
  }
  const joystickButton = element('btn-joystick');
  joystickButton.addEventListener('click', () => {
    joystickButton.setAttribute('aria-pressed', String(emulator.toggleJoystick()));
    canvas.focus();
  });
  window.addEventListener('gamepadconnected', (event) => {
    emulator.flash(t('flash.gamepad', { name: event.gamepad.id.slice(0, 40) }));
  });
  const tabs = bindTabs(emulator);
  filterButton.addEventListener('click', () => {
    emulator.nextFilter();
  });
  window.addEventListener('keydown', (event) => {
    if (event.code !== PAUSE_KEY) return;
    event.preventDefault();
    emulator.togglePause();
  });
  window.addEventListener('paste', (event) => {
    const text = event.clipboardData?.getData('text');
    if (!text) return;
    event.preventDefault();
    emulator.typeText(text);
  });
  bindDiskDrop(emulator, tabs);
  const games = bindDisks(emulator);
  bindBasicEditor(element('basic-editor'), {
    insert: (disk, name) => {
      emulator.drives[0].insert(disk, name);
    },
    type: (text) => {
      showView('emulator');
      emulator.typeText(text);
      canvas.focus();
    },
  });
  overlay.addEventListener('click', () => {
    overlay.classList.add('hidden');
    canvas.focus();
  });
  return games;
}

/** The tab bar under the screen: drives, tape, states and the debugger. */
function bindTabs(emulator: Emulator): Tabs {
  const tabs = new Tabs(element('panel-tabs'), 'drive-a');
  tabs.onSelect = (name) => {
    if (name === 'debugger') emulator.debugger.update();
  };
  tabs.select(tabs.current, false);
  emulator.debugger.show = () => {
    tabs.select('debugger');
  };
  return tabs;
}

/** What the Disks screen and shared links do with a game: insert it, restart, show the emulator. */
function gameHost(emulator: Emulator): GameHost {
  return {
    insert: (disk, name) => {
      emulator.drives[0].insert(disk, name);
    },
    boot: (command) => {
      showView('emulator');
      emulator.boot(command);
    },
    flash: (text) => {
      emulator.flash(text);
    },
  };
}

/** The Disks screen: the games built next to the page (npm run games), started in one click. */
function bindDisks(emulator: Emulator): Promise<GameListing[]> {
  return bindGames(element('games'), gameHost(emulator)).then((games) => {
    element('games')
      .querySelector<HTMLElement>('.disks-empty')
      ?.toggleAttribute('hidden', games.length > 0);
    return games;
  });
}

/** Files dropped on the page: .dsk in a drive (B when dropped on its panel), .sna, .cdt, .tzx. */
function bindDiskDrop(emulator: Emulator, tabs: Tabs): void {
  const setDragging = (on: boolean): void => {
    monitor.classList.toggle('dragging', on);
  };
  window.addEventListener('dragover', (event) => {
    event.preventDefault();
    setDragging(true);
  });
  window.addEventListener('dragleave', () => {
    setDragging(false);
  });
  window.addEventListener('drop', (event) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer?.files[0];
    if (!file) return;
    // Dropped on drive B's panel or tab: drive B; anywhere else: drive A.
    const target =
      event.target instanceof Element
        ? (event.target.closest('.drive') ?? tabs.panelOf(event.target) ?? null)
        : null;
    const panel = emulator.drives.find((d) => d.root === target) ?? emulator.drives[0];
    emulator.openFile(file, panel.drive);
  });
}

/** Fetches the first image of the local disk/ directory, if the server publishes one. */
async function loadStartupDisk(): Promise<{ name: string; disk: DiskImage } | undefined> {
  try {
    const index = await fetch(DISK_INDEX_URL);
    if (!index.ok) return undefined;
    const names = (await index.json()) as string[];
    const name = names.at(0);
    if (name === undefined) return undefined;
    const image = await loadRom(`${ROOT}disk/${encodeURIComponent(name)}`);
    return { name, disk: parseDsk(image) };
  } catch (error) {
    console.warn('No start-up disc', error);
    return undefined;
  }
}

const VIEWS = ['emulator', 'disks', 'editor', 'help'] as const;
type View = (typeof VIEWS)[number];

/** Shows one screen of the page; the URL hash (#emulator, #editor) remembers it. */
function showView(view: View): void {
  // #help-keyboard and the like are anchors inside the help screen.
  if (!location.hash.startsWith(`#${view}`)) history.replaceState(null, '', `#${view}`);
  for (const name of VIEWS) {
    element(`view-${name}`).hidden = name !== view;
    const link = document.querySelector(`[data-view="${name}"]`);
    if (name === view) link?.setAttribute('aria-current', 'page');
    else link?.removeAttribute('aria-current');
  }
  if (view === 'editor') element('basic-editor').querySelector('textarea')?.focus();
}

function bindViews(): void {
  const fromHash = (): View => VIEWS.find((view) => location.hash.startsWith(`#${view}`)) ?? 'emulator';
  window.addEventListener('hashchange', () => {
    showView(fromHash());
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
  });
  showView(fromHash());
}

/** Installs the service worker (production only): the page then works offline and installs as an app. */
function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker
    .register(`${ROOT}sw.js`)
    .then(() => navigator.serviceWorker.ready)
    .then((registration) => {
      // What this first visit loaded before the worker was there.
      const loaded = performance.getEntriesByType('resource').map((entry) => entry.name);
      registration.active?.postMessage({ cache: [location.href.split('#')[0], ...loaded] });
    })
    .catch((error: unknown) => {
      console.warn('No offline mode', error);
    });
}

async function main(): Promise<void> {
  renderIcons(document);
  bindLanguage(element('language') as HTMLSelectElement);
  statusText.textContent = t('status.booting');
  overlayText.textContent = t('screen.loading');
  bindViews();
  registerServiceWorker();
  let system: Uint8Array;
  let amsdos: Uint8Array;
  try {
    [system, amsdos] = await Promise.all([loadRom(SYSTEM_ROM_URL), loadRom(AMSDOS_ROM_URL)]);
  } catch (error) {
    console.error(error);
    overlayText.textContent = t('screen.noRom');
    return;
  }
  // ?crtc=0 to ?crtc=4 picks the CRTC chip, for software that behaves differently on each.
  const crtcType = parseCrtcType(new URLSearchParams(location.search).get('crtc'));
  const emulator = new Emulator(new Cpc({ system, upper: { [AMSDOS_SLOT]: amsdos } }, { crtcType }));
  const games = bindControls(emulator);
  emulator.showTexts();
  onLanguageChange(() => {
    emulator.showTexts();
  });
  // The discs left in the drives last time win over the local disk/ directory.
  const [restoredA] = await Promise.all(emulator.drives.map((drive) => drive.restore()));
  if (!restoredA) {
    const startupDisk = await loadStartupDisk();
    if (startupDisk) emulator.drives[0].insert(startupDisk.disk, startupDisk.name);
  }
  overlayText.textContent = t('screen.focus');
  setTimeout(() => {
    overlay.classList.add('hidden');
  }, 1500);
  emulator.start();
  // A shared link (?disk=neonheat) starts that game straight away.
  const shared = sharedGame(await games, location.search);
  if (shared) {
    launchGame(shared, gameHost(emulator)).catch((error: unknown) => {
      console.error(error);
    });
  }
}

main().catch((error: unknown) => {
  console.error(error);
  overlay.classList.remove('hidden');
  overlayText.textContent = error instanceof Error ? error.message : String(error);
});
