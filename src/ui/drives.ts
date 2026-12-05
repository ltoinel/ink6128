import type { Cpc } from '../cpc/cpc';
import { autostartCommand, parseDsk, type DiskImage } from '../disk/dsk';
import { createBlankDisk, serializeDsk } from '../disk/dsk-writer';
import { t } from '../i18n/i18n';
import { debounce, download, storage } from './storage';

const DRIVE_LETTERS = ['A', 'B'] as const;
/** Disc writes are saved to the browser a moment after the CPC stops writing. */
const SAVE_DELAY_MS = 1000;
const storageKey = (drive: number): string => `drive-${DRIVE_LETTERS[drive]}`;

function child(root: HTMLElement, selector: string): HTMLElement {
  const found = root.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`Missing ${selector}`);
  return found;
}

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
  private readonly fileInput: HTMLInputElement;
  private readonly save = debounce(() => {
    void this.persist();
  }, SAVE_DELAY_MS);

  constructor(
    readonly root: HTMLElement,
    private readonly cpc: Cpc,
    readonly drive: number,
    /** Types a command on the CPC keyboard. */
    private readonly type: (text: string) => void,
  ) {
    this.nameText = child(root, '.drive-name');
    this.commandText = child(root, '.drive-command');
    this.modifiedBadge = child(root, '.drive-modified');
    this.fileInput = child(root, 'input[type=file]') as HTMLInputElement;
    this.buttons = {
      run: child(root, '[data-action=run]'),
      download: child(root, '[data-action=download]'),
      eject: child(root, '[data-action=eject]'),
    };
    this.bind();
    this.show();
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
  }

  async insertFile(file: File): Promise<void> {
    try {
      this.insert(parseDsk(new Uint8Array(await file.arrayBuffer())), file.name);
    } catch (error) {
      this.insert(undefined);
      this.nameText.textContent = `${file.name}: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  /** The CPC wrote to the disc: mark it and save it shortly. */
  written(): void {
    this.modifiedBadge.hidden = false;
    this.save();
  }

  /** Puts back the disc this drive held in the previous visit. */
  async restore(): Promise<boolean> {
    const stored = await storage.get(storageKey(this.drive)).catch(() => undefined);
    if (!stored) return false;
    try {
      this.insert(parseDsk(stored.bytes), stored.name, stored.modified ?? false);
      return true;
    } catch (error) {
      // A damaged copy must not keep the CPC from starting: forget it.
      console.warn('Dropping a saved disc that cannot be read', error);
      await storage.remove(storageKey(this.drive)).catch(() => undefined);
      return false;
    }
  }

  private async persist(): Promise<void> {
    const disk = this.disk;
    const key = storageKey(this.drive);
    try {
      if (disk)
        await storage.put(key, { name: this.name, bytes: serializeDsk(disk), modified: this.modified });
      else await storage.remove(key);
    } catch (error) {
      console.warn('Could not keep the disc in the browser', error);
    }
  }

  private get modified(): boolean {
    return !this.modifiedBadge.hidden;
  }

  private bind(): void {
    const on = (action: string, handler: () => void): void => {
      child(this.root, `[data-action=${action}]`).addEventListener('click', handler);
    };
    on('run', () => {
      if (this.runCommand) this.type(`${this.runCommand}\n`);
    });
    on('insert', () => {
      this.fileInput.click();
    });
    on('new', () => {
      this.insert(createBlankDisk(), 'blank.dsk');
    });
    on('download', () => {
      const disk = this.disk;
      if (disk) download(serializeDsk(disk), this.name || 'disc.dsk');
    });
    on('eject', () => {
      this.insert(undefined);
    });
    this.fileInput.addEventListener('change', () => {
      const file = this.fileInput.files?.[0];
      if (file) void this.insertFile(file);
      this.fileInput.value = '';
    });
  }

  /** Shows the drive again, in the current language. */
  refresh(): void {
    this.show();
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
export function createDrives(cpc: Cpc, type: (text: string) => void): DrivePanel[] {
  const panels = DRIVE_LETTERS.map((_, drive) => {
    const root = document.querySelector<HTMLElement>(`.drive[data-drive="${drive}"]`);
    if (!root) throw new Error(`Missing panel for drive ${drive}`);
    return new DrivePanel(root, cpc, drive, type);
  });
  cpc.fdc.onWrite = (drive) => {
    panels[drive].written();
  };
  return panels;
}
