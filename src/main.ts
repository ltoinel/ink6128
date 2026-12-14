import { AudioOutput } from './audio';
import { cpc6128, CPU_CLOCK, parseCrtcType, type Cpc, SCREEN_HEIGHT, SCREEN_WIDTH } from './cpc/cpc';
import type { QueueReport } from './ui/audio-queue';
import { bindBasicEditor } from './ui/basic-editor';
import { renderIcons } from './ui/icons';
import { createRenderer, type Renderer } from './ui/renderer';
import { createDrives, type DrivePanel } from './ui/drives';
import { bindGames } from './ui/games';
import { launchGame, sharedGame, symbolsInUse, type GameHost, type GameListing } from './ui/game-list';
import type { SymbolTable } from './cpc/symbols';
import { DISC_BUILT_EVENT, DISC_FAILED_EVENT, discTitle, rebootsAfterBuild } from './ui/disc-reload';
import { fileKind, splitDropped } from './ui/file-kind';
import { siteRoot, t } from './i18n/i18n';
import { bindLanguage } from './ui/translate-page';
import { bindSnapshots, type SnapshotControls } from './ui/snapshots';
import { TapePanel } from './ui/tape-panel';
import { DebuggerPanel } from './ui/debugger-panel';
import { Tabs } from './ui/tabs';
import { byId, child } from './ui/dom';
import { errorText, fetchOk } from './ui/fetch';
import { listenShortcuts, onShortcut } from './ui/shortcuts';
import { StatusBar } from './ui/status-bar';
import { Toolbar } from './ui/toolbar';
import { TouchKeyboard } from './ui/touch-keyboard';
import { BootCommand } from './ui/boot-command';
import { FrameLoop } from './ui/frame-loop';
import { VIEW_SHOWN, ViewRouter, VIEWS, type View } from './ui/views';
import type { DiskImage } from './disk/dsk';
import { KeyboardInput, isEditable, pageKeepsDrop } from './input';
import { gamepadKeys } from './joystick';

/** The ROMs, games and service worker sit at the site's root, also seen from /fr/ and the like. */
const ROOT = siteRoot(location.pathname);
const SYSTEM_ROM_URL = `${ROOT}roms/cpc6128.rom`;
const AMSDOS_ROM_URL = `${ROOT}roms/amsdos.rom`;
/** Longest slice of time emulated in one go, so a background tab does not have to catch up. */
const MAX_FRAME_MS = 100;
const T_STATES_PER_MS = CPU_CLOCK / 1000;

/** The parts of the page around the screen. */
interface Page {
  readonly canvas: HTMLCanvasElement;
  readonly monitor: HTMLElement;
  /** The monitor and the touch keyboard: what goes fullscreen. */
  readonly console: HTMLElement;
  readonly overlay: HTMLElement;
  readonly overlayText: HTMLElement;
  /** Shown when a frame fails: the error, and buttons to reset the CPC or reload the page. */
  readonly crash: HTMLElement;
}

function findPage(): Page {
  return {
    canvas: byId('screen', HTMLCanvasElement),
    monitor: byId('monitor'),
    console: byId('console'),
    overlay: byId('overlay'),
    overlayText: byId('overlay-text'),
    crash: byId('crash'),
  };
}

async function loadRom(url: string): Promise<Uint8Array> {
  return new Uint8Array(await (await fetchOk(url)).arrayBuffer());
}

/** Drives the emulator from requestAnimationFrame and paints its frame buffer. */
class Emulator {
  private readonly input: KeyboardInput;
  private readonly renderer: Renderer;
  private readonly audio = new AudioOutput();
  private readonly toolbar: Toolbar;
  private readonly touchKeyboard: TouchKeyboard;
  private isPaused = false;
  readonly drives: DrivePanel[];
  readonly snapshots: SnapshotControls;
  readonly tape: TapePanel;
  readonly debugger: DebuggerPanel;
  /** A command to type once the CPC has started (see boot). */
  private readonly bootCommand = new BootCommand();
  private readonly loop: FrameLoop;
  /** Called when a frame fails and the loop stops. */
  onCrash = (error: unknown): void => {
    console.error(error);
  };
  private lastTime = performance.now();
  private drawnFrame = -1;

  constructor(
    private readonly cpc: Cpc,
    private readonly page: Page,
    private readonly status: StatusBar,
  ) {
    this.renderer = createRenderer(page.canvas, SCREEN_WIDTH, SCREEN_HEIGHT);
    this.input = new KeyboardInput(cpc.keyboard);
    this.input.attach(window);
    // The machine sounds: the drive's head steps and the key clicks, reported by the core.
    cpc.fdc.onHeadStep = (step) => {
      this.audio.headSteps(step);
    };
    this.input.onKeyPress = () => {
      this.audio.keyClick();
    };
    this.touchKeyboard = new TouchKeyboard(byId('touch-keyboard'), this.input, [
      byId('btn-keyboard'),
      byId('btn-keyboard-corner'),
    ]);
    cpc.onFrame = () => {
      this.input.tick();
      this.touchKeyboard.tick();
      const command = this.bootCommand.frame();
      if (command) this.input.typeText(command);
    };
    this.toolbar = new Toolbar(
      {
        renderer: this.renderer,
        audio: this.audio,
        psg: cpc.psg,
        input: this.input,
        screen: page.canvas,
        fullscreenArea: page.console,
      },
      this,
    );
    const typeAndFocus = (text: string): void => {
      this.typeText(text);
      this.focus();
    };
    const notify = (text: string): void => {
      this.flash(text);
    };
    this.drives = createDrives(cpc, typeAndFocus, notify);
    this.tape = new TapePanel(byId('tape'), cpc, typeAndFocus, notify);
    this.snapshots = bindSnapshots(cpc, byId('states'), notify);
    this.debugger = new DebuggerPanel(byId('debugger'), cpc, this);
    this.loop = new FrameLoop(
      this.frame,
      (step) => requestAnimationFrame(step),
      (error) => {
        // The drive hum would go on over a stopped machine.
        this.audio.setMotor(false);
        this.onCrash(error);
      },
    );
  }

  /** Shows a short message in the status bar. */
  flash(text: string): void {
    this.status.flash(text);
  }

  /**
   * Opens files dropped together: their discs go in the given drive, as a set
   * when there are several (a game on several discs); each other file is opened on its own.
   */
  openFiles(files: readonly File[], drive = 0): void {
    const { discs, others } = splitDropped(files);
    if (discs.length > 0) void this.drives[drive].insertFiles(discs);
    for (const file of others) this.openFile(file, drive);
  }

  /** Opens a file dropped or chosen by the user: a snapshot, a tape, or a disc for the given drive. */
  openFile(file: File, drive = 0): void {
    switch (fileKind(file.name)) {
      case 'snapshot':
        void this.snapshots.open(file);
        break;
      case 'tape':
        void this.tape.insertFile(file);
        break;
      case 'disc':
        void this.drives[drive].insertFiles([file]);
        break;
      case 'unknown':
        // Not a disc, a tape or a snapshot: nothing is touched.
        this.flash(t('file.unknown', { name: file.name }));
        break;
    }
  }

  start(): void {
    this.status.show(this.paused);
    this.loop.start();
  }

  /** After a failed frame: resets the CPC and runs the loop again. */
  restart(): void {
    this.reset();
    // The error's Reset button is gone: the keyboard goes back to the CPC.
    this.focus();
    this.loop.start();
  }

  /** The sound queue's last report, for checking the sound from the console (window.ink6128.audio). */
  get audioReport(): QueueReport | undefined {
    return this.audio.report;
  }

  /** Gives the keyboard back to the CPC. */
  focus(): void {
    this.page.canvas.focus();
  }

  /** Reads the first connected gamepad into joystick 0. */
  private pollGamepad(): void {
    const pad = navigator.getGamepads().find((p) => p !== null);
    this.input.setExternal('gamepad', pad ? gamepadKeys(pad) : []);
  }

  /** Whether the machine is paused; setPaused changes it, with the toolbar and the status bar. */
  get paused(): boolean {
    return this.isPaused;
  }

  togglePause(): void {
    this.setPaused(!this.paused);
  }

  setPaused(paused: boolean): void {
    if (paused === this.paused) return;
    this.isPaused = paused;
    this.toolbar.showPause();
    this.status.show(paused);
    this.debugger.update();
  }

  /**
   * Restarts the CPC. The focus stays where it is: the toolbar gives it back
   * to the screen after a mouse click only, so a keyboard user stays on the button.
   */
  reset(): void {
    this.bootCommand.cancel();
    this.input.releaseAll();
    this.cpc.reset();
    this.debugger.update();
  }

  /** Restarts the CPC and types a command once BASIC is ready, e.g. RUN"GAME. */
  boot(command: string): void {
    this.reset();
    this.focus();
    this.setPaused(false);
    this.bootCommand.schedule(command);
  }

  typeText(text: string): void {
    this.input.typeText(text);
  }

  private readonly frame = (now: number): void => {
    const realMs = now - this.lastTime;
    const elapsed = Math.min(realMs, MAX_FRAME_MS);
    this.lastTime = now;
    const running = !this.paused;
    if (running) {
      this.pollGamepad();
      // The audio clock sets the pace: the CPC runs up to 0.5 % faster or slower (AudioOutput.rate).
      const tStates = Math.round(elapsed * T_STATES_PER_MS * this.audio.rate);
      this.cpc.run(tStates);
      // The speed readout compares the CPC time run with the real time, cap included.
      this.status.frame(realMs, tStates / T_STATES_PER_MS);
      this.audio.play(this.cpc.psg.takeSamples());
      this.tape.update();
      if (this.cpc.breakpointHit !== undefined) this.debugger.onBreak();
    }
    // The hum follows the drive motor (&FA7E), and stops while the machine is paused.
    this.audio.setMotor(running && this.cpc.fdc.motorOn);
    this.debugger.tick();
    // The last whole CPC frame (swapped in at VSYNC, so never half drawn) is
    // uploaded once; on 120 Hz screens every other draw only repaints.
    const fresh = this.cpc.frameCount !== this.drawnFrame;
    this.renderer.draw(fresh ? this.cpc.video.frameBuffer : undefined);
    this.drawnFrame = this.cpc.frameCount;
  };
}

/** Shows one screen of the page at a time (src/ui/views.ts decides which). */
const router = new ViewRouter({
  get hash() {
    return location.hash;
  },
  replaceHash: (hash) => {
    history.replaceState(null, '', hash);
  },
  display: (view) => {
    for (const name of VIEWS) {
      byId(`view-${name}`).hidden = name !== view;
      const link = document.querySelector(`[data-view="${name}"]`);
      if (name === view) link?.setAttribute('aria-current', 'page');
      else link?.removeAttribute('aria-current');
    }
    if (view === 'editor') {
      byId(`view-${view}`).dispatchEvent(new Event(VIEW_SHOWN));
      byId('basic-editor').querySelector('textarea')?.focus();
    }
  },
  focus: focusView,
  scrollTo: (id) => {
    document.getElementById(id)?.scrollIntoView();
  },
});

function bindControls(emulator: Emulator, page: Page): void {
  window.addEventListener('gamepadconnected', (event) => {
    emulator.flash(t('flash.gamepad', { name: event.gamepad.id.slice(0, 40) }));
  });
  const tabs = bindTabs(emulator);
  onShortcut('pause', () => {
    emulator.togglePause();
  });
  listenShortcuts(window);
  window.addEventListener('paste', (event) => {
    // A field of the page (the debugger's addresses) takes its own paste.
    if (isEditable(event.target)) return;
    const text = event.clipboardData?.getData('text');
    if (!text) return;
    event.preventDefault();
    emulator.typeText(text);
  });
  bindDiskDrop(emulator, tabs, page.monitor);
  const driveA = emulator.drives[0];
  const editor = bindBasicEditor(byId('basic-editor'), {
    insert: (disk, name) => driveA.insert(disk, name),
    type: (text) => {
      router.show('emulator');
      emulator.typeText(text);
      emulator.focus();
    },
    disk: () => driveA.disk,
    written: () => {
      driveA.written();
    },
  });
  // The editor lists the files of drive A: when its screen is shown, and again when the
  // disc changes or the CPC writes to it.
  const editorView = byId('view-editor');
  editorView.addEventListener(VIEW_SHOWN, () => {
    editor.refresh();
  });
  driveA.onChange = () => {
    if (!editorView.hidden) editor.refresh();
  };
  page.overlay.addEventListener('click', () => {
    page.overlay.classList.add('hidden');
    emulator.focus();
  });
  bindCrash(emulator, page.crash);
}

/** The error overlay: a failed frame stops the machine and says so, with a way out. */
function bindCrash(emulator: Emulator, crash: HTMLElement): void {
  const text = child(crash, '[data-crash=text]');
  const resetButton = child(crash, '[data-crash=reset]');
  const reloadButton = child(crash, '[data-crash=reload]');
  emulator.onCrash = (error) => {
    console.error(error);
    text.textContent = t('crash.message', { error: errorText(error) });
    resetButton.textContent = t('crash.reset');
    reloadButton.textContent = t('crash.reload');
    crash.hidden = false;
    resetButton.focus();
  };
  resetButton.addEventListener('click', () => {
    crash.hidden = true;
    emulator.restart();
  });
  reloadButton.addEventListener('click', () => {
    location.reload();
  });
}

/** The tab bar under the screen: drives, tape, states and the debugger. */
function bindTabs(emulator: Emulator): Tabs {
  const tabs = new Tabs(byId('panel-tabs'), 'drive-a');
  tabs.onSelect = (name) => {
    if (name === 'debugger') emulator.debugger.update();
  };
  tabs.select(tabs.current, false);
  emulator.debugger.show = () => {
    tabs.select('debugger');
  };
  return tabs;
}

/**
 * What the Disks screen, shared links and rebuilt discs do with a game: insert
 * it, restart, show the emulator. It remembers the game last started, whose
 * labels the debugger shows while its disc is in drive A.
 */
class GameSession implements GameHost {
  /** The game last started from the Disks screen or a shared link. */
  private game: GameListing | undefined;
  /** Its program's labels (npm run disks writes them for a disc assembled from Z80 sources). */
  private symbols: SymbolTable | undefined;

  constructor(private readonly emulator: Emulator) {
    emulator.debugger.symbols = () => symbolsInUse(this.game, this.symbols, emulator.drives[0].fileName);
  }

  get startedGame(): GameListing | undefined {
    return this.game;
  }

  insert(disk: DiskImage, name: string): boolean {
    return this.emulator.drives[0].insert(disk, name);
  }

  boot(command: string): void {
    router.show('emulator');
    this.emulator.boot(command);
  }

  flash(text: string): void {
    this.emulator.flash(text);
  }

  started(game: GameListing, symbols: SymbolTable | undefined): void {
    this.game = game;
    this.symbols = symbols;
    this.emulator.debugger.update();
  }
}

/**
 * npm run dev only (scripts/disk-watch.ts): a disc of disks/ was rebuilt after
 * a save. The game running from it starts again; a failed build is shown under
 * the screen until the disc builds, and the machine carries on.
 */
function bindDiscRebuilds(
  hot: NonNullable<ImportMeta['hot']>,
  emulator: Emulator,
  session: GameSession,
  games: readonly GameListing[],
): void {
  const notice = document.createElement('p');
  notice.setAttribute('role', 'alert');
  notice.style.cssText = 'color: #ff7a7a; font-family: monospace; white-space: pre-wrap';
  hot.on(DISC_BUILT_EVENT, ({ id }) => {
    if (notice.dataset.disc === id) notice.remove();
    const game = session.startedGame;
    if (game && rebootsAfterBuild(id, game, emulator.drives[0].fileName)) {
      launchGame(game, session, undefined, 'no-cache').catch((error: unknown) => {
        emulator.flash(`${game.title}: ${errorText(error)}`);
      });
    } else {
      emulator.flash(t('games.rebuilt', { title: discTitle(id, games) }));
    }
  });
  hot.on(DISC_FAILED_EVENT, ({ id, message }) => {
    notice.textContent = t('games.buildFailed', { title: discTitle(id, games), error: message });
    notice.dataset.disc = id;
    document.querySelector('.statusbar')?.after(notice);
  });
}

/** The Disks screen: the discs built next to the page (npm run disks), started in one click. */
function bindDisks(session: GameSession): Promise<GameListing[]> {
  return bindGames(byId('games'), session).then((games) => {
    byId('games')
      .querySelector<HTMLElement>('.disks-empty')
      ?.toggleAttribute('hidden', games.length > 0);
    return games;
  });
}

/** Files dropped on the page: .dsk in a drive (B when dropped on its panel), several as a set; .sna, .cdt, .tzx. */
function bindDiskDrop(emulator: Emulator, tabs: Tabs, monitor: HTMLElement): void {
  const setDragging = (on: boolean): void => {
    monitor.classList.toggle('dragging', on);
  };
  // Text dragged inside the BASIC editor is left to the browser; files are taken everywhere.
  const pageKeeps = (event: DragEvent): boolean =>
    pageKeepsDrop(event.target, [...(event.dataTransfer?.types ?? [])]);
  window.addEventListener('dragover', (event) => {
    if (pageKeeps(event)) return;
    event.preventDefault();
    setDragging(true);
  });
  window.addEventListener('dragleave', () => {
    setDragging(false);
  });
  window.addEventListener('drop', (event) => {
    if (pageKeeps(event)) return;
    event.preventDefault();
    setDragging(false);
    const files = [...(event.dataTransfer?.files ?? [])];
    if (files.length === 0) return;
    // Dropped on drive B's panel or tab: drive B; anywhere else: drive A.
    const target =
      event.target instanceof Element
        ? (event.target.closest('.drive') ?? tabs.panelOf(event.target) ?? null)
        : null;
    const panel = emulator.drives.find((d) => d.root === target) ?? emulator.drives[0];
    emulator.openFiles(files, panel.drive);
  });
}

function bindViews(): void {
  window.addEventListener('hashchange', () => {
    router.hashChanged();
  });
  router.start();
  // The skip link goes to the main content without changing the screen (#main is no screen).
  document.querySelector('.skip-link')?.addEventListener('click', (event) => {
    event.preventDefault();
    byId('main').focus();
  });
}

/** Gives the focus to a screen: the CPC screen itself, or the heading of the others. */
function focusView(view: View): void {
  if (view === 'emulator') {
    byId('screen').focus();
    return;
  }
  const heading = byId(`view-${view}`).querySelector<HTMLElement>('h1');
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus();
}

declare global {
  interface Window {
    /** Read-only facts for checking the emulator from the browser console. */
    readonly ink6128?: { readonly audio: QueueReport | undefined };
  }
}

/**
 * Lets the console read the sound queue's report: `ink6128.audio` gives its level,
 * whether it plays, and its underruns and drops since the sound started (#71).
 */
function exposeToConsole(emulator: Emulator): void {
  Object.defineProperty(window, 'ink6128', {
    value: Object.freeze({
      get audio() {
        return emulator.audioReport;
      },
    }),
  });
}

/** Installs the service worker (production only): the page then works offline and installs as an app. */
function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const container = navigator.serviceWorker;
  // What the page loaded, maybe before the worker was there or through an older one.
  const sendLoaded = (worker: ServiceWorker | null | undefined): void => {
    const loaded = performance.getEntriesByType('resource').map((entry) => entry.name);
    worker?.postMessage({ cache: [location.href.split('#')[0], ...loaded] });
  };
  // A new deployment's worker takes over an open page (skipWaiting, claim): it has its own cache.
  container.addEventListener('controllerchange', () => {
    sendLoaded(container.controller);
  });
  container
    .register(`${ROOT}sw.js`)
    .then(() => container.ready)
    .then((registration) => {
      sendLoaded(container.controller ?? registration.active);
    })
    .catch((error: unknown) => {
      console.warn('No offline mode', error);
    });
}

async function main(): Promise<void> {
  const page = findPage();
  const status = new StatusBar();
  renderIcons(document);
  bindLanguage(byId('language', HTMLSelectElement));
  status.message(t('status.booting'));
  page.overlayText.textContent = t('screen.loading');
  bindViews();
  registerServiceWorker();
  let system: Uint8Array;
  let amsdos: Uint8Array;
  try {
    [system, amsdos] = await Promise.all([loadRom(SYSTEM_ROM_URL), loadRom(AMSDOS_ROM_URL)]);
  } catch (error) {
    console.error(error);
    page.overlayText.textContent = t('screen.noRom');
    return;
  }
  // ?crtc=0 to ?crtc=4 picks the CRTC chip, for software that behaves differently on each.
  const crtcType = parseCrtcType(new URLSearchParams(location.search).get('crtc'));
  const emulator = new Emulator(cpc6128(system, amsdos, { crtcType }), page, status);
  bindControls(emulator, page);
  const session = new GameSession(emulator);
  const games = bindDisks(session);
  exposeToConsole(emulator);
  // The discs left in the drives last time are put back.
  await Promise.all(emulator.drives.map((drive) => drive.restore()));
  page.overlay.classList.add('hidden');
  emulator.start();
  // Keys reach the CPC at once, without a click, unless the user has focused something else meanwhile.
  router.machineStarted(document.activeElement !== null && document.activeElement !== document.body);
  if (import.meta.hot) bindDiscRebuilds(import.meta.hot, emulator, session, await games);
  // A shared link (?disk=neonheat) starts that game straight away.
  const shared = sharedGame(await games, location.search);
  if (shared) {
    launchGame(shared, session).catch((error: unknown) => {
      console.error(error);
    });
  }
}

main().catch((error: unknown) => {
  console.error(error);
  byId('overlay').classList.remove('hidden');
  byId('overlay-text').textContent = errorText(error);
});
