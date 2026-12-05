import { t } from '../i18n/i18n';
import type { Cpc } from '../cpc/cpc';
import { parseTzx } from '../tape/tzx';
import { setButton } from './icons';

/** Typed by Run: switch the firmware to tape, load the first program, then "any key". */
const RUN_FROM_TAPE = '|TAPE\nRUN"\n ';

function child(root: HTMLElement, selector: string): HTMLElement {
  const found = root.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`Missing ${selector}`);
  return found;
}

/** The cassette deck in the page: insert a .cdt, PLAY/STOP, rewind, progress. */
export class TapePanel {
  private name = '';
  private readonly nameText: HTMLElement;
  private readonly progressBar: HTMLProgressElement;
  private readonly playButton: HTMLElement;
  private readonly fileInput: HTMLInputElement;

  constructor(
    private readonly root: HTMLElement,
    private readonly cpc: Cpc,
    private readonly type: (text: string) => void,
  ) {
    this.nameText = child(root, '.drive-name');
    this.progressBar = child(root, 'progress') as HTMLProgressElement;
    this.playButton = child(root, '[data-action=play]');
    this.fileInput = child(root, 'input[type=file]') as HTMLInputElement;
    this.bind();
    this.show();
  }

  async insertFile(file: File): Promise<void> {
    try {
      this.cpc.tape.insert(parseTzx(new Uint8Array(await file.arrayBuffer())));
      this.name = file.name;
    } catch (error) {
      this.cpc.tape.insert(undefined);
      this.name = `${file.name}: ${error instanceof Error ? error.message : String(error)}`;
    }
    this.show();
  }

  /** Called every frame: the tape moves under the CPC's control. */
  update(): void {
    const tape = this.cpc.tape;
    this.progressBar.value = tape.progress;
    this.root.classList.toggle('spinning', tape.playing && tape.motorOn);
    const playing = this.playButton.getAttribute('aria-pressed') === 'true';
    if (playing !== tape.playing) this.showPlay();
  }

  private bind(): void {
    const tape = this.cpc.tape;
    const on = (action: string, handler: () => void): void => {
      child(this.root, `[data-action=${action}]`).addEventListener('click', handler);
    };
    on('play', () => {
      tape.playing = !tape.playing && tape.loaded;
      this.showPlay();
    });
    on('rewind', () => {
      tape.rewind();
      this.update();
    });
    on('run', () => {
      tape.rewind();
      tape.playing = true;
      this.showPlay();
      this.type(RUN_FROM_TAPE);
    });
    on('insert', () => {
      this.fileInput.click();
    });
    on('eject', () => {
      tape.insert(undefined);
      this.name = '';
      this.show();
    });
    this.fileInput.addEventListener('change', () => {
      const file = this.fileInput.files?.[0];
      if (file) void this.insertFile(file);
      this.fileInput.value = '';
    });
  }

  private showPlay(): void {
    const playing = this.cpc.tape.playing;
    this.playButton.setAttribute('aria-pressed', String(playing));
    setButton(this.playButton, playing ? 'stop' : 'play', t(playing ? 'tape.stop' : 'tape.play'));
  }

  /** Shows the deck again, in the current language. */
  refresh(): void {
    this.showPlay();
    this.show();
  }

  private show(): void {
    const loaded = this.cpc.tape.loaded;
    this.root.classList.toggle('loaded', loaded);
    this.nameText.textContent = this.name || t('tape.empty');
    this.nameText.title = this.name;
    for (const action of ['play', 'rewind', 'run', 'eject']) {
      child(this.root, `[data-action=${action}]`).hidden = !loaded;
    }
    this.progressBar.hidden = !loaded;
    this.showPlay();
    this.update();
  }
}
