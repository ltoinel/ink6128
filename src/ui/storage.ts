import { createFileStore } from './idb-store';

export type { StoredFile } from './idb-store';

/** Discs, save states and BASIC listings kept in this browser's IndexedDB. */
export const storage = createFileStore(() => indexedDB);

/** Offers bytes to the user as a file download. */
export function download(bytes: Uint8Array, name: string): void {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}
