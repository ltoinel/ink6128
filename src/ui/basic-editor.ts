import { basicSource, writeFile } from '../disk/amsdos';
import type { DiskImage } from '../disk/dsk';
import { createBlankDisk, serializeDsk } from '../disk/dsk-writer';
import { t } from '../i18n/i18n';
import {
  basicFiles,
  discFileName,
  fileName,
  hasFile,
  listedName,
  openBasicFile,
  DEFAULT_FILENAME,
  readEditorState,
  saveBasicFile,
  type EditorSource,
  type EditorState,
} from './basic-files';
import { exampleDiscName, loadExample, loadExampleList, type ExampleListing } from './basic-examples';
import { checkListing, type Diagnostic } from '../basic/syntax';
import { debounce } from './debounce';
import { child, errorText, onActions } from './dom';
import { listingName, SavedListings } from './saved-listings';
import { settings } from './safe-storage';
import { download, storage } from './storage';
import { CHECK_DELAY_MS, describe, lineMarks, MAX_LISTED, selection, summary } from './syntax-check';

/** The marks of the gutter, as the problems list shows the severity: an icon, not a colour alone. */
const MARK_ICONS = { error: '✖', warning: '▲' } as const;

/** The listing in progress and where it comes from are kept in the browser between visits. */
const DRAFT_KEY = 'ink6128-basic-draft';
const STATE_KEY = 'ink6128-basic-state';
/** What the line above the listing says it comes from. */
const SOURCE_LABEL = {
  disc: 'editor.fromDisc',
  browser: 'editor.fromBrowser',
  example: 'editor.fromExample',
} as const;
/** The line height of the text area and of its gutter, in pixels (src/style.css). */
const LINE_HEIGHT_PX = 24;
const DEFAULT_LISTING = `10 MODE 1: INK 0,1: INK 1,24
20 PRINT "Hello from Ink6128!"
30 FOR i = 1 TO 10: PRINT i;: NEXT
`;

export interface BasicEditorActions {
  /** Puts the generated disc in drive A. */
  insert(disk: DiskImage, name: string): void;
  /** Types text on the CPC keyboard. */
  type(text: string): void;
  /** The disc in drive A, if any. */
  disk(): DiskImage | undefined;
  /** The editor wrote to the disc in drive A: the drive panel marks and keeps it. */
  written(): void;
}

export interface BasicEditor {
  /** Lists again the files of drive A and the listings kept in the browser. */
  refresh(): void;
}

/**
 * The BASIC editor: writes a listing in the page, opens and saves the BASIC
 * files of drive A, keeps listings in the browser, and turns a listing into a
 * disc (an ASCII file, which RUN"NAME loads as on a real CPC).
 */
export function bindBasicEditor(root: HTMLElement, actions: BasicEditorActions): BasicEditor {
  const panel = new EditorPanel(root, actions);
  return {
    refresh: () => {
      panel.refresh();
    },
  };
}

class EditorPanel {
  private readonly source: HTMLTextAreaElement;
  private readonly nameInput: HTMLInputElement;
  private readonly message: HTMLElement;
  private readonly current: HTMLElement;
  private readonly discList: HTMLElement;
  private readonly savedList: HTMLElement;
  private readonly exampleList: HTMLElement;
  private readonly listings = new SavedListings(storage);
  private readonly marks: HTMLElement;
  private readonly checkStatus: HTMLElement;
  private readonly problems: HTMLElement;
  /** The syntax check runs once typing pauses (src/basic/syntax.ts); it never blocks saving or running. */
  private readonly checkSoon = debounce(() => {
    this.check();
  }, CHECK_DELAY_MS);
  private state: EditorState;

  constructor(
    private readonly root: HTMLElement,
    private readonly actions: BasicEditorActions,
  ) {
    this.source = child(root, 'textarea', HTMLTextAreaElement);
    this.nameInput = child(root, 'input[name=filename]', HTMLInputElement);
    this.message = child(root, '.editor-message');
    this.current = child(root, '.editor-current');
    this.discList = child(root, '.editor-disc-files');
    this.savedList = child(root, '.editor-saved');
    this.exampleList = child(root, '.editor-examples');
    this.marks = child(root, '.editor-marks');
    this.checkStatus = child(root, '.editor-check');
    this.problems = child(root, '.editor-problems');
    this.state = readEditorState(settings.getItem(STATE_KEY));
    this.source.value = settings.getItem(DRAFT_KEY) ?? DEFAULT_LISTING;
    this.nameInput.value = this.state.filename;
    this.source.addEventListener('input', () => {
      // Storage blocked or full: the draft lasts this visit only, and the editor says so.
      if (!settings.setItem(DRAFT_KEY, this.source.value)) this.say(t('editor.draftNotKept'), false);
      this.update({ changed: true });
      this.checkSoon();
    });
    // The gutter follows the listing as it scrolls.
    this.source.addEventListener('scroll', () => {
      this.marks.style.transform = `translateY(${-this.source.scrollTop}px)`;
    });
    this.nameInput.addEventListener('input', () => {
      this.update({ filename: this.nameInput.value });
    });
    // Keys typed in the editor are for the editor, not for the CPC.
    for (const type of ['keydown', 'keyup', 'paste'] as const) {
      root.addEventListener(type, (event) => {
        event.stopPropagation();
      });
    }
    this.bindActions();
    this.showSource();
    this.refresh();
    void this.listExamples();
    this.check();
  }

  refresh(): void {
    this.listDisc();
    void this.listSaved();
  }

  private bindActions(): void {
    onActions(this.root, {
      new: () => {
        if (!this.mayDiscard()) return;
        this.load('', undefined);
        this.nameInput.value = DEFAULT_FILENAME;
        this.update({ filename: DEFAULT_FILENAME });
      },
      'save-disc': () => {
        this.saveToDisc();
      },
      'save-browser': () => {
        void this.saveInBrowser();
      },
      'insert-run': () => {
        const built = this.build();
        if (!built) return;
        this.actions.insert(built.disk, `${built.file.split('.')[0].toLowerCase()}.dsk`);
        this.actions.type(`RUN"${built.file}\n`);
      },
      download: () => {
        const built = this.build();
        if (built) download(serializeDsk(built.disk), `${built.file.split('.')[0].toLowerCase()}.dsk`);
      },
    });
  }

  /** A new disc holding only this listing. */
  private build(): { disk: DiskImage; file: string } | undefined {
    try {
      const file = discFileName(this.nameInput.value);
      const disk = createBlankDisk();
      writeFile(disk, file, basicSource(this.source.value));
      this.say('');
      return { disk, file };
    } catch (error) {
      this.fail(error);
      return undefined;
    }
  }

  private saveToDisc(): void {
    const disk = this.actions.disk();
    if (!disk) {
      this.say(t('editor.noDisc'), false);
      return;
    }
    if (disk.writeProtected) {
      this.say(t('editor.writeProtected'), false);
      return;
    }
    const file = discFileName(this.nameInput.value);
    const name = listedName(file);
    try {
      // Decision of issue #30: replacing a file of the disc always asks first.
      if (hasFile(disk, file) && !confirm(t('editor.replaceFile', { name }))) return;
      saveBasicFile(disk, file, this.source.value);
    } catch (error) {
      this.fail(error);
      return;
    }
    this.actions.written();
    this.nameInput.value = file;
    this.update({ source: { kind: 'disc', name }, filename: file, changed: false });
    this.say(t('editor.savedToDisc', { name, command: `RUN"${file}` }));
    this.listDisc();
  }

  private async saveInBrowser(): Promise<void> {
    const opened = this.state.source?.kind === 'browser' ? this.state.source.name : undefined;
    const name = listingName(prompt(t('editor.saveAs'), opened ?? listedName(this.nameInput.value)));
    if (name === undefined) return;
    try {
      const replacing = name !== opened && (await this.listings.has(name));
      if (replacing && !confirm(t('editor.replaceListing', { name }))) return;
      await this.listings.save(name, this.source.value);
    } catch (error) {
      this.fail(error);
      return;
    }
    this.update({ source: { kind: 'browser', name }, changed: false });
    this.say(t('editor.savedInBrowser', { name }));
    await this.listSaved();
  }

  private openFromDisc(file: string): void {
    const disk = this.actions.disk();
    if (!disk || !this.mayDiscard()) return;
    try {
      // A file without extension keeps its name when saved back: "ASC." (see discFileName).
      this.load(openBasicFile(disk, fileName(file)), { kind: 'disc', name: file });
      this.nameInput.value = fileName(file);
      this.update({ filename: fileName(file) });
    } catch (error) {
      this.fail(error);
    }
  }

  private async openFromBrowser(name: string): Promise<void> {
    if (!this.mayDiscard()) return;
    try {
      const text = await this.listings.open(name);
      if (text === undefined) throw new Error(t('editor.missingListing', { name }));
      this.load(text, { kind: 'browser', name });
    } catch (error) {
      this.fail(error);
    }
  }

  private async remove(name: string): Promise<void> {
    if (!confirm(t('editor.deleteListing', { name }))) return;
    try {
      await this.listings.remove(name);
    } catch (error) {
      this.fail(error);
      return;
    }
    const source = this.state.source;
    // The text stays in the editor, now a listing of its own.
    if (source?.kind === 'browser' && source.name === name) this.update({ source: undefined, changed: true });
    await this.listSaved();
  }

  /** Changes not saved anywhere are only dropped once the user says so. */
  private mayDiscard(): boolean {
    return !this.state.changed || this.source.value.trim() === '' || confirm(t('editor.discard'));
  }

  private load(text: string, source: EditorSource | undefined): void {
    this.source.value = text;
    this.source.scrollTop = 0;
    this.check();
    settings.setItem(DRAFT_KEY, text);
    this.update({ source, changed: false });
    this.say('');
    this.source.focus();
  }

  private update(change: Partial<EditorState>): void {
    this.state = { ...this.state, ...change };
    settings.setItem(STATE_KEY, JSON.stringify(this.state));
    this.showSource();
  }

  private showSource(): void {
    const { source, changed } = this.state;
    const where =
      source === undefined ? t('editor.untitled') : t(SOURCE_LABEL[source.kind], { name: source.name });
    this.current.textContent = changed && source ? `${where} ${t('editor.changed')}` : where;
    this.root.querySelectorAll<HTMLElement>('[data-source]').forEach((item) => {
      item.classList.toggle('current', item.dataset.source === sourceId(source));
    });
  }

  private listDisc(): void {
    const disk = this.actions.disk();
    const files = basicFiles(disk);
    const empty = disk ? t('editor.noBasicFile') : t('editor.noDisc');
    fillList(this.discList, files, empty, (file) => {
      return listItem(file, sourceId({ kind: 'disc', name: file }), () => {
        this.openFromDisc(file);
      });
    });
    this.showSource();
  }

  private async listSaved(): Promise<void> {
    let names: string[];
    try {
      names = await this.listings.names();
    } catch (error) {
      console.warn('Could not read the listings kept in the browser', error);
      names = [];
    }
    fillList(this.savedList, names, t('editor.noSaved'), (name) => {
      const item = listItem(name, sourceId({ kind: 'browser', name }), () => {
        void this.openFromBrowser(name);
      });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'editor-delete';
      remove.textContent = '×';
      remove.title = t('editor.delete', { name });
      remove.setAttribute('aria-label', remove.title);
      remove.addEventListener('click', () => {
        void this.remove(name);
      });
      item.append(remove);
      return item;
    });
    this.showSource();
  }

  /** The examples of basic/ (issue #67), listed by their title. */
  private async listExamples(): Promise<void> {
    let examples: ExampleListing[];
    try {
      examples = await loadExampleList();
    } catch (error) {
      console.warn('Could not read the BASIC examples', error);
      fillList(this.exampleList, [], t('editor.examplesError'), () => document.createElement('li'));
      return;
    }
    fillList(this.exampleList, examples, t('editor.noExamples'), (example) => {
      return listItem(example.title, sourceId({ kind: 'example', name: example.title }), () => {
        void this.openExample(example);
      });
    });
    this.showSource();
  }

  /** An example replaces the listing (once unsaved changes may go), named for the CPC's disc. */
  private async openExample(example: ExampleListing): Promise<void> {
    if (!this.mayDiscard()) return;
    try {
      this.load(await loadExample(example.file), { kind: 'example', name: example.title });
    } catch (error) {
      this.fail(error);
      return;
    }
    const file = exampleDiscName(example.file);
    this.nameInput.value = file;
    this.update({ filename: file });
  }

  /** Checks the listing, marks its lines and lists the problems. */
  private check(): void {
    const text = this.source.value;
    const diagnostics = checkListing(text);
    this.marks.replaceChildren(
      ...lineMarks(diagnostics).map(({ line, severity, problems }) => {
        const mark = document.createElement('span');
        mark.className = `editor-mark ${severity}`;
        mark.textContent = MARK_ICONS[severity];
        mark.style.top = `${line * LINE_HEIGHT_PX}px`;
        mark.title = problems.map((problem) => describe(problem, t)).join('\n');
        return mark;
      }),
    );
    const said = summary(diagnostics, t);
    // Only a change is announced, not every pause in typing.
    if (this.checkStatus.textContent !== said) this.checkStatus.textContent = said;
    this.checkStatus.classList.toggle('ok', diagnostics.length === 0);
    this.listProblems(text, diagnostics);
  }

  private listProblems(text: string, diagnostics: Diagnostic[]): void {
    const items = diagnostics.slice(0, MAX_LISTED).map((problem) => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `editor-problem ${problem.severity}`;
      const icon = document.createElement('span');
      icon.className = 'editor-problem-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = MARK_ICONS[problem.severity];
      button.append(icon, describe(problem, t));
      button.addEventListener('click', () => {
        this.reveal(text, problem);
      });
      item.append(button);
      return item;
    });
    if (diagnostics.length > MAX_LISTED) {
      const more = document.createElement('li');
      more.className = 'editor-empty';
      more.textContent = t('editor.check.more', { count: diagnostics.length - MAX_LISTED });
      items.push(more);
    }
    this.problems.replaceChildren(...items);
  }

  /** Puts the cursor on a problem: its characters selected, its line in view. */
  private reveal(text: string, problem: Diagnostic): void {
    if (this.source.value !== text) {
      this.check();
      return;
    }
    const { start, end } = selection(text, problem);
    this.source.focus();
    this.source.setSelectionRange(start, end);
    this.source.scrollTop = Math.max(0, problem.line * LINE_HEIGHT_PX - this.source.clientHeight / 3);
  }

  private say(text: string, ok = true): void {
    this.message.textContent = text;
    this.message.classList.toggle('ok', ok);
  }

  private fail(error: unknown): void {
    this.say(errorText(error), false);
  }
}

function sourceId(source: EditorSource | undefined): string {
  return source ? `${source.kind}:${source.name}` : '';
}

/** Fills a list with one item per entry, or a line saying it is empty. */
function fillList<T>(list: HTMLElement, entries: T[], empty: string, item: (entry: T) => HTMLElement): void {
  if (entries.length === 0) {
    const none = document.createElement('li');
    none.className = 'editor-empty';
    none.textContent = empty;
    list.replaceChildren(none);
  } else {
    list.replaceChildren(...entries.map(item));
  }
}

/** A list entry: a button that opens it. */
function listItem(name: string, id: string, open: () => void): HTMLElement {
  const item = document.createElement('li');
  item.dataset.source = id;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'editor-open';
  button.textContent = name;
  button.title = t('editor.open', { name });
  button.addEventListener('click', open);
  item.append(button);
  return item;
}
