/**
 * A tiny key-value store on IndexedDB, to keep discs, save states and BASIC
 * listings between visits. DOM-free: the page gives it the browser's
 * indexedDB, the tests a fake one.
 */

const DATABASE = 'ink6128';
const STORE = 'files';

export interface StoredFile {
  name: string;
  bytes: Uint8Array;
  /** The CPC wrote to it since it was inserted. */
  modified?: boolean;
  /** A disc in a drive that holds a set of several: its place in the set (see saved-disc.ts). */
  slot?: number;
}

export interface FileStore {
  keys(): Promise<string[]>;
  get(key: string): Promise<StoredFile | undefined>;
  put(key: string, file: StoredFile): Promise<void>;
  remove(key: string): Promise<void>;
}

function open(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(DATABASE, 1);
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

/**
 * Runs one request in its own transaction. It settles with the transaction,
 * not the request: a write only counts once the transaction has committed,
 * and a transaction aborted after its request succeeded (the browser reports
 * an exceeded quota that way) is a failure.
 */
async function run<T>(
  factory: () => IDBFactory,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest,
): Promise<T> {
  const db = await open(factory());
  return new Promise<T>((resolve, reject) => {
    let request: IDBRequest;
    let transaction: IDBTransaction;
    try {
      transaction = db.transaction(STORE, mode);
      request = action(transaction.objectStore(STORE));
    } catch (error) {
      db.close();
      reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    transaction.oncomplete = () => {
      db.close();
      resolve(request.result as T);
    };
    // A failed request also aborts its transaction: whichever comes first rejects.
    transaction.onerror = transaction.onabort = () => {
      db.close();
      reject(transaction.error ?? request.error ?? new Error('IndexedDB transaction aborted'));
    };
  });
}

/** The store, on the IndexedDB the factory gives (read when the store is first used). */
export function createFileStore(factory: () => IDBFactory): FileStore {
  return {
    keys: async () =>
      (await run<IDBValidKey[]>(factory, 'readonly', (store) => store.getAllKeys())).map(String),
    get: (key) => run(factory, 'readonly', (store) => store.get(key)),
    put: (key, file) => run(factory, 'readwrite', (store) => store.put(file, key)),
    remove: (key) => run(factory, 'readwrite', (store) => store.delete(key)),
  };
}
