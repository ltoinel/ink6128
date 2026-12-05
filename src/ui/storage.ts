/** A tiny key-value store on IndexedDB, to keep discs and save states between visits. */

const DATABASE = 'ink6128';
const STORE = 'files';

export interface StoredFile {
  name: string;
  bytes: Uint8Array;
  /** The CPC wrote to it since it was inserted. */
  modified?: boolean;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error ?? new Error('IndexedDB unavailable'));
    };
  });
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const request = action(db.transaction(STORE, mode).objectStore(STORE));
    request.onsuccess = () => {
      resolve(request.result as T);
      db.close();
    };
    request.onerror = () => {
      reject(request.error ?? new Error('IndexedDB request failed'));
      db.close();
    };
  });
}

export const storage = {
  get: (key: string): Promise<StoredFile | undefined> => run('readonly', (store) => store.get(key)),
  put: (key: string, file: StoredFile): Promise<void> => run('readwrite', (store) => store.put(file, key)),
  remove: (key: string): Promise<void> => run('readwrite', (store) => store.delete(key)),
};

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

/** Runs a function at most once per delay, after the last call (to batch disc writes). */
export function debounce(action: () => void, delayMs: number): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return () => {
    clearTimeout(timer);
    timer = setTimeout(action, delayMs);
  };
}
