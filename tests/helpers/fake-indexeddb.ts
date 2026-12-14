/**
 * A small in-memory stand-in for IndexedDB, enough for src/ui/idb-store.ts:
 * one database, object stores of key-value pairs, and transactions that
 * commit, or abort when told to, the way a browser reports an exceeded quota.
 */

type Handler = ((this: unknown, event: Event) => unknown) | null;

class FakeRequest {
  result: unknown;
  error: DOMException | null = null;
  onsuccess: Handler = null;
  onerror: Handler = null;
  onupgradeneeded: Handler = null;
}

/** How the next write transactions end. */
export interface FakeFailures {
  /** The next write transaction aborts after its request succeeded (QuotaExceededError). */
  abortNextWrite?: boolean;
  /** The next request fails (its transaction then aborts too). */
  failNextRequest?: boolean;
  /** Starting the next transaction throws (the connection is closing, say). */
  failNextTransaction?: boolean;
  /** Opening the database fails. */
  failOpen?: boolean;
}

/** An open database, as far as the store uses it. */
interface FakeConnection {
  onclose: Handler;
  onversionchange: Handler;
  close: () => void;
}

export class FakeIndexedDb {
  readonly stores = new Map<string, Map<string, unknown>>();
  readonly failures: FakeFailures = {};
  /** Databases open right now. */
  openConnections = 0;
  /** Connections opened so far. */
  opens = 0;
  /** The connections opened, to close them as the browser may. */
  readonly connections: FakeConnection[] = [];

  readonly factory = {
    open: (): FakeRequest => {
      const request = new FakeRequest();
      setTimeout(() => {
        if (this.failures.failOpen) {
          request.error = new DOMException('blocked', 'SecurityError');
          request.onerror?.call(request, new Event('error'));
          return;
        }
        const db = this.database();
        request.result = db;
        this.openConnections++;
        this.opens++;
        this.connections.push(db);
        if (this.stores.size === 0) request.onupgradeneeded?.call(request, new Event('upgradeneeded'));
        request.onsuccess?.call(request, new Event('success'));
      });
      return request;
    },
  } as unknown as IDBFactory;

  private database(): FakeConnection & Record<string, unknown> {
    let open = true;
    return {
      onclose: null,
      onversionchange: null,
      createObjectStore: (name: string) => {
        this.stores.set(name, new Map());
      },
      // Closing a closed connection does nothing, as in a browser.
      close: () => {
        if (open) this.openConnections--;
        open = false;
      },
      transaction: (name: string, mode: IDBTransactionMode) => this.transaction(name, mode),
    };
  }

  private transaction(name: string, mode: IDBTransactionMode): unknown {
    if (this.failures.failNextTransaction) {
      this.failures.failNextTransaction = false;
      throw new DOMException('The database connection is closing', 'InvalidStateError');
    }
    const data = this.stores.get(name);
    if (!data) throw new DOMException(`No store ${name}`, 'NotFoundError');
    const staged = new Map(data);
    const transaction = {
      error: null as DOMException | null,
      oncomplete: null as Handler,
      onerror: null as Handler,
      onabort: null as Handler,
      objectStore: () => store,
    };
    const finish = (request: FakeRequest, outcome: () => unknown): FakeRequest => {
      setTimeout(() => {
        if (this.failures.failNextRequest) {
          this.failures.failNextRequest = false;
          request.error = new DOMException('request failed', 'DataError');
          request.onerror?.call(request, new Event('error'));
          transaction.error = request.error;
          transaction.onerror?.call(transaction, new Event('error'));
          transaction.onabort?.call(transaction, new Event('abort'));
          return;
        }
        request.result = outcome();
        request.onsuccess?.call(request, new Event('success'));
        setTimeout(() => {
          if (mode === 'readwrite' && this.failures.abortNextWrite) {
            this.failures.abortNextWrite = false;
            transaction.error = new DOMException('quota exceeded', 'QuotaExceededError');
            transaction.onabort?.call(transaction, new Event('abort'));
            return;
          }
          this.stores.set(name, staged);
          transaction.oncomplete?.call(transaction, new Event('complete'));
        });
      });
      return request;
    };
    const store = {
      get: (key: string) => finish(new FakeRequest(), () => staged.get(key)),
      getAllKeys: () => finish(new FakeRequest(), () => [...staged.keys()]),
      put: (value: unknown, key: string) =>
        finish(new FakeRequest(), () => {
          staged.set(key, value);
          return key;
        }),
      delete: (key: string) =>
        finish(new FakeRequest(), () => {
          staged.delete(key);
          return undefined;
        }),
    };
    return transaction;
  }
}
