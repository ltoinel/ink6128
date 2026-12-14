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
 * The store's connection, opened on first use and kept: every operation then
 * starts its transaction without opening the database first, so a save made
 * as the page goes away (pagehide) has its transaction before the page is
 * gone. It is opened again after the browser closes it, after another tab
 * asks for a new version, or when a transaction cannot start on it.
 */
class Connection {
  private db: Promise<IDBDatabase> | undefined;
  private opened: IDBDatabase | undefined;

  constructor(private readonly factory: () => IDBFactory) {}

  get(): Promise<IDBDatabase> {
    this.db ??= open(this.factory()).then(
      (db) => {
        db.onclose = () => {
          this.forget(db);
        };
        db.onversionchange = () => {
          this.forget(db);
        };
        this.opened = db;
        return db;
      },
      (error: unknown) => {
        this.db = undefined;
        throw error;
      },
    );
    return this.db;
  }

  /** Closes the connection; the next operation opens another. */
  forget(db: IDBDatabase): void {
    db.close();
    if (this.opened !== db) return;
    this.db = this.opened = undefined;
  }
}

/**
 * Runs one request in its own transaction. It settles with the transaction,
 * not the request: a write only counts once the transaction has committed,
 * and a transaction aborted after its request succeeded (the browser reports
 * an exceeded quota that way) is a failure.
 */
async function run<T>(
  connection: Connection,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest,
): Promise<T> {
  const db = await connection.get();
  return new Promise<T>((resolve, reject) => {
    let request: IDBRequest;
    let transaction: IDBTransaction;
    try {
      transaction = db.transaction(STORE, mode);
      request = action(transaction.objectStore(STORE));
    } catch (error) {
      // The connection is closing, say: the next operation opens another.
      connection.forget(db);
      reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    transaction.oncomplete = () => {
      resolve(request.result as T);
    };
    // A failed request also aborts its transaction: whichever comes first rejects.
    transaction.onerror = transaction.onabort = () => {
      reject(transaction.error ?? request.error ?? new Error('IndexedDB transaction aborted'));
    };
  });
}

/** The store, on the IndexedDB the factory gives (read when the store is first used). */
export function createFileStore(factory: () => IDBFactory): FileStore {
  const connection = new Connection(factory);
  return {
    keys: async () =>
      (await run<IDBValidKey[]>(connection, 'readonly', (store) => store.getAllKeys())).map(String),
    get: (key) => run(connection, 'readonly', (store) => store.get(key)),
    put: (key, file) => run(connection, 'readwrite', (store) => store.put(file, key)),
    remove: (key) => run(connection, 'readwrite', (store) => store.delete(key)),
  };
}
