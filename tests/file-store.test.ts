import { describe, expect, it } from 'vitest';
import { createFileStore } from '../src/ui/idb-store';
import { FakeIndexedDb } from './helpers/fake-indexeddb';

const file = { name: 'game.dsk', bytes: new Uint8Array([1, 2, 3]), modified: true };

function setUp(): { db: FakeIndexedDb; store: ReturnType<typeof createFileStore> } {
  const db = new FakeIndexedDb();
  return { db, store: createFileStore(() => db.factory) };
}

describe('the browser store of discs, states and listings', () => {
  it('keeps files, lists them and removes them', async () => {
    const { db, store } = setUp();
    await store.put('drive-A', file);
    expect(await store.get('drive-A')).toEqual(file);
    expect(await store.keys()).toEqual(['drive-A']);
    await store.remove('drive-A');
    expect(await store.get('drive-A')).toBeUndefined();
    expect(db.openConnections).toBe(0);
  });

  it('only says a write is done once its transaction has committed', async () => {
    const { db, store } = setUp();
    const written = store.put('drive-A', file);
    // The request has succeeded by now, but the transaction has not committed yet.
    await new Promise((resolve) => setTimeout(resolve));
    expect(db.stores.get('files')?.has('drive-A')).toBe(false);
    await written;
    expect(db.stores.get('files')?.get('drive-A')).toEqual(file);
  });

  it('fails a write whose transaction aborts after the request succeeded (quota)', async () => {
    const { db, store } = setUp();
    db.failures.abortNextWrite = true;
    await expect(store.put('drive-A', file)).rejects.toMatchObject({ name: 'QuotaExceededError' });
    expect(await store.get('drive-A')).toBeUndefined();
    expect(db.openConnections).toBe(0);
  });

  it('fails a request that fails, and a removal that aborts', async () => {
    const { db, store } = setUp();
    await store.put('drive-A', file);
    db.failures.failNextRequest = true;
    await expect(store.put('drive-A', { ...file, name: 'other.dsk' })).rejects.toMatchObject({
      name: 'DataError',
    });
    db.failures.abortNextWrite = true;
    await expect(store.remove('drive-A')).rejects.toMatchObject({ name: 'QuotaExceededError' });
    expect(await store.get('drive-A')).toEqual(file);
    expect(db.openConnections).toBe(0);
  });

  it('fails when a transaction cannot start', async () => {
    const { db, store } = setUp();
    db.failures.failNextTransaction = true;
    await expect(store.put('drive-A', file)).rejects.toMatchObject({ name: 'InvalidStateError' });
    expect(db.openConnections).toBe(0);
  });

  it('fails when the database cannot be opened, or there is none', async () => {
    const { db, store } = setUp();
    db.failures.failOpen = true;
    await expect(store.keys()).rejects.toMatchObject({ name: 'SecurityError' });
    const none = createFileStore(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    await expect(none.get('drive-A')).rejects.toMatchObject({ name: 'SecurityError' });
  });
});
