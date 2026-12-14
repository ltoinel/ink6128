import type { Cpc } from '../cpc/cpc';
import { autostartCommand, parseDsk, type DiskImage } from '../disk/dsk';
import { createBlankDisk, serializeDsk } from '../disk/dsk-writer';
import { t } from '../i18n/i18n';
import { bindFilesInput, child, make, onActions } from './dom';
import { debounce } from './debounce';
import { DownloadedDiscs, replaceQuestion } from './disc-replace';
import { DiscSet, orderDiscs, type Disc } from './disc-set';
import { MAX_FILE_BYTES, openOrReport } from './file-kind';
import { restoreSavedDiscs, saveDiscInDrive, saveDiscOfSet, saveDiscSet } from './saved-disc';
import { serialQueue } from './serial';
import { onShortcut } from './shortcuts';
import { download, storage } from './storage';

const DRIVE_LETTERS = ['A', 'B'] as const;
/** Disc writes are saved to the browser a moment after the CPC stops writing. */
const SAVE_DELAY_MS = 1000;
const storageKey = (drive: number): string => `drive-${DRIVE_LETTERS[drive]}`;

/**
 * One disc drive in the page: shows the disc, inserts, creates, downloads and
 * ejects discs, swaps between the discs of a set (a game on several discs),
 * and keeps the drive's contents in the browser between visits.
 */
export class DrivePanel {
  /** The discs this drive can take, one of them in it. */
  private readonly set = new DiscSet();
  private runCommand: string | undefined;
  private readonly nameText: HTMLElement;
  private readonly discList: HTMLSelectElement;
  private readonly commandText: HTMLElement;
  private readonly modifiedBadge: HTMLElement;
  private readonly buttons: Record<'run' | 'next' | 'download' | 'eject', HTMLElement>;
  private readonly save = debounce(() => {
    void this.keep(() => this.saveInDrive());
  }, SAVE_DELAY_MS);
  /** The saves to the browser, one after the other: a swap must not interleave with a set's save. */
  private readonly saves = serialQueue();
  /** The discs downloaded since the CPC last wrote to them. */
  private readonly downloaded = new DownloadedDiscs();
  /** The disc was changed: inserted, swapped, ejected or written to. */
  onChange: (() => void) | undefined;

  constructor(
    readonly root: HTMLElement,
    private readonly cpc: Cpc,
    readonly drive: number,
    /** Types a command on the CPC keyboard. */
    private readonly type: (text: string) => void,
    /** Shows a short message in the status bar. */
    private readonly notify: (text: string) => void,
  ) {
    this.nameText = child(root, '.drive-name');
    this.discList = child(root, '.drive-discs', HTMLSelectElement);
    this.commandText = child(root, '.drive-command');
    this.modifiedBadge = child(root, '.drive-modified');
    this.buttons = {
      run: child(root, '[data-action=run]'),
      next: child(root, '[data-action=next]'),
      download: child(root, '[data-action=download]'),
      eject: child(root, '[data-action=eject]'),
    };
    this.bind();
    this.show();
  }

  /** The name of the disc in the drive ('' when empty). */
  get fileName(): string {
    return this.set.current?.name ?? '';
  }

  get disk(): DiskImage | undefined {
    return this.cpc.fdc.disk(this.drive);
  }

  /** The drive holds a set of several discs to swap between. */
  get swappable(): boolean {
    return this.set.swappable;
  }

  /**
   * Puts a disc in the drive (undefined ejects it), in place of its set. Nothing is typed.
   * False when the user chose to keep the drive's modified disc (see insertSet).
   */
  insert(disk: DiskImage | undefined, name = '', modified = false): boolean {
    return this.insertSet(disk ? [{ disk, name, modified }] : []);
  }

  /**
   * Puts a set of discs in place of the drive's, the one at slot in the drive.
   * The discs leaving lose their copy in the browser: when the CPC wrote to one
   * and it was not downloaded since, the user is asked first, and false means
   * they kept it (nothing changed).
   */
  insertSet(discs: readonly Disc[], slot = 0): boolean {
    const question = replaceQuestion(this.set.all, this.downloaded, this.letter);
    if (question !== undefined && !confirm(question)) return false;
    // A write still waiting for its delay belongs to a disc that is leaving.
    this.save.cancel();
    this.set.replace(discs, slot);
    this.load();
    void this.keep(() => saveDiscSet(storage, this.key, this.set.all, this.set.slot));
    return true;
  }

  /**
   * Inserts .dsk files: several make a set, in the order of their names, with
   * the first one in the drive. A file that cannot be read is reported and
   * left out; when none can, the drive and its saved copy are left alone.
   */
  async insertFiles(files: readonly File[]): Promise<void> {
    const discs: Disc[] = [];
    for (const file of orderDiscs(files)) {
      const disk = await openOrReport(file, parseDsk, MAX_FILE_BYTES.disc, this.notify);
      if (disk) discs.push({ disk, name: file.name, modified: false });
    }
    if (discs.length === 0 || !this.insertSet(discs)) return;
    if (discs.length > 1)
      this.notify(t('drive.setInserted', { drive: this.letter, count: discs.length, name: this.fileName }));
  }

  /** Takes the disc out and puts in the one at slot of the set, as a player swaps discs. */
  swapTo(slot: number): void {
    const out = this.set.current;
    const outSlot = this.set.slot;
    if (!out || slot === outSlot || !this.set.select(slot)) return;
    // The disc taken out keeps its writes; any still waiting for the delay are in it now.
    this.save.cancel();
    this.load();
    void this.keep(async () => {
      await saveDiscOfSet(storage, this.key, out, outSlot);
      await this.saveInDrive();
    });
    this.notify(t('drive.swapped', { drive: this.letter, name: this.fileName }));
  }

  /** Puts the next disc of the set in, the first one after the last. */
  next(): void {
    if (this.set.swappable) this.swapTo((this.set.slot + 1) % this.set.size);
  }

  /** The CPC (or the BASIC editor) wrote to the disc: mark it and save it shortly. */
  written(): void {
    const disc = this.set.current;
    if (!disc) return;
    disc.modified = true;
    this.downloaded.written(disc);
    this.modifiedBadge.hidden = false;
    this.save();
    this.onChange?.();
  }

  /** Saves at once a disc write still waiting for its delay: the page is going away. */
  flushSave(): void {
    this.save.flush();
  }

  /** Puts back the discs this drive held in the previous visit. */
  async restore(): Promise<boolean> {
    const saved = await restoreSavedDiscs(storage, this.key);
    if (!saved) return false;
    this.set.replace(saved.discs, saved.slot);
    this.load();
    return true;
  }

  private get key(): string {
    return storageKey(this.drive);
  }

  private get letter(): string {
    return DRIVE_LETTERS[this.drive];
  }

  /** Puts the set's current disc in the CPC's drive and shows it. */
  private load(): void {
    const disc = this.set.current;
    this.cpc.insertDisk(disc?.disk, this.drive);
    this.runCommand = disc && this.drive === 0 ? autostartCommand(disc.disk) : undefined;
    this.show();
    this.onChange?.();
  }

  /** Saves the disc in the drive, or forgets it when the drive is empty. */
  private saveInDrive(): Promise<void> {
    const disc = this.set.current;
    if (!disc) return storage.remove(this.key);
    return saveDiscInDrive(storage, this.key, disc, this.set.swappable ? this.set.slot : undefined);
  }

  /**
   * Runs a save to the browser once the saves before it are done; one that
   * fails leaves the discs only in this page.
   */
  private keep(save: () => Promise<void>): Promise<void> {
    return this.saves(async () => {
      try {
        await save();
      } catch (error) {
        // Quota exceeded, private browsing, storage blocked: the disc only lives in this page now.
        console.warn('Could not keep the disc in the browser', error);
        if (this.disk) this.notify(t('drive.notKept', { drive: this.letter }));
      }
    });
  }

  private bind(): void {
    const chooseFiles = bindFilesInput(this.root, (files) => {
      void this.insertFiles(files);
    });
    onActions(this.root, {
      run: () => {
        if (this.runCommand) this.type(`${this.runCommand}\n`);
      },
      insert: chooseFiles,
      next: () => {
        this.next();
      },
      new: () => {
        this.insert(createBlankDisk(), 'blank.dsk');
      },
      download: () => {
        const disc = this.set.current;
        if (!disc) return;
        download(serializeDsk(disc.disk), this.fileName || 'disc.dsk');
        this.downloaded.downloaded(disc);
      },
      eject: () => {
        this.insert(undefined);
      },
    });
    this.discList.addEventListener('change', () => {
      this.swapTo(Number(this.discList.value));
    });
  }

  private show(): void {
    const disc = this.set.current;
    const several = this.set.swappable;
    this.root.classList.toggle('loaded', disc !== undefined);
    this.nameText.textContent = disc ? disc.name : t('drive.empty');
    this.nameText.title = disc?.name ?? '';
    // A set shows its discs in a list instead of the name, the one in the drive chosen.
    this.nameText.hidden = several;
    this.discList.hidden = this.buttons.next.hidden = !several;
    this.discList.replaceChildren(
      ...this.set.all.map((other, slot) => make('option', '', other.name, { value: slot })),
    );
    this.discList.value = String(this.set.slot);
    this.commandText.textContent = this.runCommand ?? '';
    this.commandText.hidden = this.buttons.run.hidden = this.runCommand === undefined;
    this.buttons.download.hidden = this.buttons.eject.hidden = disc === undefined;
    this.modifiedBadge.hidden = !disc?.modified;
  }
}

/** Creates the panels of drives A and B and routes disc writes to them. */
export function createDrives(
  cpc: Cpc,
  type: (text: string) => void,
  notify: (text: string) => void,
): DrivePanel[] {
  const panels = DRIVE_LETTERS.map(
    (_, drive) => new DrivePanel(child(document, `.drive[data-drive="${drive}"]`), cpc, drive, type, notify),
  );
  cpc.fdc.onWrite = (drive) => {
    panels[drive].written();
  };
  // Games ask for their next disc in drive A; the key works in full screen too.
  onShortcut(
    'nextDisc',
    () => {
      panels[0].next();
    },
    () => panels[0].swappable,
  );
  // A SAVE just before the tab is closed or hidden must not wait for the delay. The page
  // may never come back after it is hidden (mobile browsers discard it), and pagehide is
  // the last event a closing page reliably gets.
  const flush = (): void => {
    for (const panel of panels) panel.flushSave();
  };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
  return panels;
}
