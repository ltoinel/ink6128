import { t } from '../i18n/i18n';
import type { Cpc } from '../cpc/cpc';
import { loadSnapshot, saveSnapshot } from '../cpc/snapshot';
import { child, errorText } from './dom';
import { MAX_FILE_BYTES, openMedium } from './file-kind';
import { onShortcut } from './shortcuts';
import { download, storage } from './storage';

const QUICK_SLOT = 'quick-state';

export interface SnapshotControls {
  /** Loads a .sna file chosen or dropped by the user. */
  open(file: File): Promise<void>;
}

/**
 * Save states: one quick slot kept in the browser (F2 saves, F4 restores),
 * plus .SNA export and import, compatible with other CPC emulators.
 */
export function bindSnapshots(cpc: Cpc, root: HTMLElement, notify: (text: string) => void): SnapshotControls {
  const button = (action: string): HTMLElement => child(root, `[data-action=${action}]`);
  const loadButton = button('load-state');

  const save = async (): Promise<void> => {
    await storage.put(QUICK_SLOT, { name: 'quick.sna', bytes: saveSnapshot(cpc) });
    loadButton.removeAttribute('disabled');
    notify(t('flash.stateSaved'));
  };
  const restore = async (): Promise<void> => {
    const stored = await storage.get(QUICK_SLOT);
    if (!stored) return;
    loadSnapshot(cpc, stored.bytes);
    notify(t('flash.stateRestored'));
  };
  const report = (error: unknown): void => {
    notify(errorText(error));
  };

  button('save-state').addEventListener('click', () => {
    save().catch(report);
  });
  loadButton.addEventListener('click', () => {
    restore().catch(report);
  });
  button('export-state').addEventListener('click', () => {
    download(saveSnapshot(cpc), `ink6128-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.sna`);
  });
  onShortcut('saveState', () => {
    save().catch(report);
  });
  onShortcut('loadState', () => {
    restore().catch(report);
  });
  storage
    .get(QUICK_SLOT)
    .then((stored) => {
      if (!stored) loadButton.setAttribute('disabled', '');
    })
    .catch(() => {
      loadButton.setAttribute('disabled', '');
    });

  return {
    open: async (file) => {
      // loadSnapshot checks the file before it touches the machine: a refused one leaves the CPC running.
      const load = (bytes: Uint8Array): void => {
        loadSnapshot(cpc, bytes);
      };
      const opened = await openMedium(file, load, MAX_FILE_BYTES.snapshot);
      if ('refused' in opened) notify(t('file.refused', { name: file.name, reason: opened.refused }));
      else notify(t('flash.loaded', { name: file.name }));
    },
  };
}
