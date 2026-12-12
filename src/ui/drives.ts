import type { Cpc } from '../cpc/cpc';
import { autostartCommand, parseDsk, type DiskImage } from '../disk/dsk';
import { createBlankDisk, serializeDsk } from '../disk/dsk-writer';
import { t } from '../i18n/i18n';
import { bindFileInput, child, onActions } from './dom';
import { debounce } from './debounce';
import { MAX_FILE_BYTES, openMedium } from './file-kind';
import { restoreSavedDisc } from './saved-disc';
import { download, storage } from './storage';

const DRIVE_LETTERS = ['A', 'B'] as const;
/** Disc writes are saved to the browser a moment after the CPC stops writing. */
const SAVE_DELAY_MS = 1000;
const storageKey = (drive: number): string => `drive-${DRIVE_LETTERS[drive]}`;

/**
 * One disc drive in the page: shows the disc, inserts, creates, downloads and
 * ejects discs, and keeps the drive's contents in the browser between visits.
 */
export class DrivePanel {
  private name = '';
  private runCommand: string | undefined;
  private readonly nameText: HTMLElement;
  private readonly commandText: HTMLElement;
  private readonly modifiedBadge: HTMLElement;
  private readonly buttons: Record<'run' | 'download' | 'eject', HTMLElement>;
  private readonly save = debounce(() => {
    void this.persist();
  }, SAVE_DELAY_MS);
  /** The disc was changed: inserted, ejected or written to. */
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
    this.commandText = child(root, '.drive-command');
    this.modifiedBadge = child(root, '.drive-modified');
    this.buttons = {
      run: child(root, '[data-action=run]'),
      download: child(root, '[data-action=download]'),
      eject: child(root, '[data-action=eject]'),
    };
    this.bind();
    this.show();
  }

  /** The name of the disc in the drive ('' when empty). */
  get fileName(): string {
    return this.name;
  }

  get disk(): DiskImage | undefined {
    return this.cpc.fdc.disk(this.drive);
  }

  /** Puts a disc in the drive (undefined ejects it). Nothing is typed. */
  insert(disk: DiskImage | undefined, name = '', modified = false): void {
    this.cpc.insertDisk(disk, this.drive);
    this.name = disk ? name : '';
    this.runCommand = disk && this.drive === 0 ? autostartCommand(disk) : undefined;
    this.modifiedBadge.hidden = !modified;
    this.show();
    void this.persist();
    this.onChange?.();
  }

  /** Inserts a .dsk file; one that cannot be read leaves the drive and its saved copy alone. */
  async insertFile(file: File): Promise<void> {
    const opened = await openMedium(file, parseDsk, MAX_FILE_BYTES.disc);
    if ('refused' in opened) this.notify(t('file.refused', { name: file.name, reason: opened.refused }));
    else this.insert(opened.medium, file.name);
  }

  /** The CPC (or the BASIC editor) wrote to the disc: mark it and save it shortly. */
  written(): void {
    this.modifiedBadge.hidden = false;
    this.save();
    this.onChange?.();
  }

  /** Saves at once a disc write still waiting for its delay: the page is going away. */
  flushSave(): void {
    this.save.flush();
  }

  /** Puts back the disc this drive held in the previous visit. */
  async restore(): Promise<boolean> {
    const saved = await restoreSavedDisc(storage, storageKey(this.drive));
    if (!saved) return false;
    this.insert(saved.disk, saved.name, saved.modified);
    return true;
  }

  private async persist(): Promise<void> {
    const disk = this.disk;
    const key = storageKey(this.drive);
    try {
      if (disk)
        await storage.put(key, { name: this.name, bytes: serializeDsk(disk), modified: this.modified });
      else await storage.remove(key);
    } catch (error) {
      // Quota exceeded, private browsing, storage blocked: the disc only lives in this page now.
      console.warn('Could not keep the disc in the browser', error);
      if (disk) this.notify(t('drive.notKept', { drive: DRIVE_LETTERS[this.drive] }));
    }
  }

  private get modified(): boolean {
    return !this.modifiedBadge.hidden;
  }

  private bind(): void {
    const chooseFile = bindFileInput(this.root, (file) => {
      void this.insertFile(file);
    });
    onActions(this.root, {
      run: () => {
        if (this.runCommand) this.type(`${this.runCommand}\n`);
      },
      insert: chooseFile,
      new: () => {
        this.insert(createBlankDisk(), 'blank.dsk');
      },
      download: () => {
        const disk = this.disk;
        if (disk) download(serializeDsk(disk), this.name || 'disc.dsk');
      },
      eject: () => {
        this.insert(undefined);
      },
    });
  }

  private show(): void {
    const loaded = this.disk !== undefined;
    this.root.classList.toggle('loaded', loaded);
    this.nameText.textContent = loaded ? this.name : t('drive.empty');
    this.nameText.title = this.name;
    this.commandText.textContent = this.runCommand ?? '';
    this.commandText.hidden = this.buttons.run.hidden = this.runCommand === undefined;
    this.buttons.download.hidden = this.buttons.eject.hidden = !loaded;
    if (!loaded) this.modifiedBadge.hidden = true;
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
