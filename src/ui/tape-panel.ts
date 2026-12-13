import { t } from '../i18n/i18n';
import type { Cpc } from '../cpc/cpc';
import { parseTzx } from '../tape/tzx';
import { bindFileInput, child, onActions } from './dom';
import { MAX_FILE_BYTES, openOrReport } from './file-kind';
import { setButton } from './icons';

/** Typed by Run: switch the firmware to tape, load the first program, then "any key". */
const RUN_FROM_TAPE = '|TAPE\nRUN"\n ';

/** The cassette deck in the page: insert a .cdt, PLAY/STOP, rewind, progress. */
export class TapePanel {
  private name = '';
  private readonly nameText: HTMLElement;
  private readonly progressBar: HTMLProgressElement;
  private readonly playButton: HTMLElement;
  /** Whether the play button shows the tape playing, so it is redrawn only when that changes. */
  private shownPlaying: boolean | undefined;

  constructor(
    private readonly root: HTMLElement,
    private readonly cpc: Cpc,
    private readonly type: (text: string) => void,
    /** Shows a short message in the status bar. */
    private readonly notify: (text: string) => void,
  ) {
    this.nameText = child(root, '.drive-name');
    this.progressBar = child(root, 'progress', HTMLProgressElement);
    this.playButton = child(root, '[data-action=play]');
    this.bind();
    this.showPlay();
    this.show();
  }

  /** Inserts a .cdt or .tzx file; one that cannot be read leaves the tape in the deck. */
  async insertFile(file: File): Promise<void> {
    const tape = await openOrReport(file, parseTzx, MAX_FILE_BYTES.tape, this.notify);
    if (!tape) return;
    this.cpc.tape.insert(tape);
    this.name = file.name;
    this.show();
  }

  /** Called every frame: the tape moves under the CPC's control. */
  update(): void {
    const tape = this.cpc.tape;
    this.progressBar.value = tape.progress;
    this.root.classList.toggle('spinning', tape.playing && tape.motorOn);
    if (this.shownPlaying !== tape.playing) this.showPlay();
  }

  private bind(): void {
    const tape = this.cpc.tape;
    const chooseFile = bindFileInput(this.root, (file) => {
      void this.insertFile(file);
    });
    onActions(this.root, {
      play: () => {
        tape.playing = !tape.playing && tape.loaded;
        this.showPlay();
      },
      rewind: () => {
        tape.rewind();
        this.update();
      },
      run: () => {
        tape.rewind();
        tape.playing = true;
        this.showPlay();
        this.type(RUN_FROM_TAPE);
      },
      insert: chooseFile,
      eject: () => {
        tape.insert(undefined);
        this.name = '';
        this.show();
      },
    });
  }

  private showPlay(): void {
    const playing = this.cpc.tape.playing;
    this.shownPlaying = playing;
    this.playButton.setAttribute('aria-pressed', String(playing));
    setButton(this.playButton, playing ? 'stop' : 'play', t(playing ? 'tape.stop' : 'tape.play'));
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
