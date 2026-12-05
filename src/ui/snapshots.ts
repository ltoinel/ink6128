import { t } from '../i18n/i18n';
import type { Cpc } from '../cpc/cpc';
import { loadSnapshot, saveSnapshot } from '../cpc/snapshot';
import { download, storage } from './storage';

const QUICK_SLOT = 'quick-state';
const SAVE_KEY = 'F2';
const LOAD_KEY = 'F4';

export interface SnapshotControls {
  /** Loads a .sna file chosen or dropped by the user. */
  open(file: File): Promise<void>;
}

/**
 * Save states: one quick slot kept in the browser (F2 saves, F4 restores),
 * plus .SNA export and import, compatible with other CPC emulators.
 */
export function bindSnapshots(cpc: Cpc, root: HTMLElement, notify: (text: string) => void): SnapshotControls {
  const button = (action: string): HTMLElement => {
    const found = root.querySelector<HTMLElement>(`[data-action=${action}]`);
    if (!found) throw new Error(`Missing snapshot button ${action}`);
    return found;
  };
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
    notify(error instanceof Error ? error.message : String(error));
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
  window.addEventListener('keydown', (event) => {
    if (event.code !== SAVE_KEY && event.code !== LOAD_KEY) return;
    event.preventDefault();
    (event.code === SAVE_KEY ? save() : restore()).catch(report);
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
      try {
        loadSnapshot(cpc, new Uint8Array(await file.arrayBuffer()));
        notify(t('flash.loaded', { name: file.name }));
      } catch (error) {
        report(error);
      }
    },
  };
}
