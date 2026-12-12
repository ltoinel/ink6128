import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { buildId, stampServiceWorker } from '../scripts/service-worker';

const SOURCE = readFileSync('public/sw.js', 'utf8');
const ORIGIN = 'https://ink6128.com';

type Handler = (event: unknown) => void;

/**
 * The caches of the origin: a map of URL to response per cache name. A put is
 * stored at once (the worker does not wait for it), so a test never races it.
 */
class FakeCaches {
  readonly stores = new Map<string, Map<string, Response>>();

  open(name: string): Promise<{
    add: (url: string) => Promise<void>;
    put: (request: { url: string }, response: Response) => Promise<void>;
    match: (request: { url: string }) => Promise<Response | undefined>;
  }> {
    let store = this.stores.get(name);
    if (!store) this.stores.set(name, (store = new Map<string, Response>()));
    const own = store;
    return Promise.resolve({
      add: (url: string) => {
        own.set(new URL(url, `${ORIGIN}/`).href, new Response('precached'));
        return Promise.resolve();
      },
      put: (request, response) => {
        own.set(request.url, response);
        return Promise.resolve();
      },
      match: (request) => Promise.resolve(own.get(request.url)?.clone()),
    });
  }

  keys(): Promise<string[]> {
    return Promise.resolve([...this.stores.keys()]);
  }

  delete(name: string): Promise<boolean> {
    return Promise.resolve(this.stores.delete(name));
  }
}

/** Runs sw.js (as the build stamps it) with a fake network and cache storage. */
function loadWorker(build: string, network: (url: string) => Promise<Response>) {
  const handlers = new Map<string, Handler>();
  const caches = new FakeCaches();
  runInNewContext(stampServiceWorker(SOURCE, build), {
    self: {
      location: { origin: ORIGIN },
      addEventListener: (type: string, handler: Handler) => handlers.set(type, handler),
      skipWaiting: () => Promise.resolve(),
      clients: { claim: () => Promise.resolve() },
    },
    caches,
    fetch: (request: { url: string }) => network(request.url),
    Response,
    URL,
    Promise,
  });
  const run = async (type: string, fields: object): Promise<Response | undefined> => {
    const waits: Promise<unknown>[] = [];
    let answer: Promise<Response> | undefined;
    handlers.get(type)?.({
      ...fields,
      waitUntil: (promise: Promise<unknown>) => waits.push(promise),
      respondWith: (promise: Promise<Response>) => (answer = promise),
    });
    const response = await answer;
    await Promise.all(waits);
    return response;
  };
  const get = (path: string, mode = 'cors') =>
    run('fetch', { request: { url: `${ORIGIN}${path}`, method: 'GET', mode } });
  return { caches, run, get };
}

const online = (body: string) => () => Promise.resolve(new Response(body));
const offline = () => Promise.reject(new TypeError('Failed to fetch'));

describe('the service worker', () => {
  it('keeps each build in its own cache and deletes the caches of older builds', async () => {
    const worker = loadWorker('1.5.0-abc', online('page'));
    await worker.caches.open('ink6128-v4');
    await worker.caches.open('ink6128-1.4.0-old');
    await worker.caches.open('another-app');
    await worker.run('install', {});
    await worker.run('activate', {});
    expect([...worker.caches.stores.keys()].sort()).toEqual(['another-app', 'ink6128-1.5.0-abc']);
    expect(worker.caches.stores.get('ink6128-1.5.0-abc')?.has(`${ORIGIN}/roms/cpc6128.rom`)).toBe(true);
  });

  it('takes the disc list, the labels and the examples from the network first', async () => {
    let body = 'old list';
    const worker = loadWorker('b', () => Promise.resolve(new Response(body)));
    for (const path of ['/disks/index.json', '/disks/aurora.sym.json', '/basic/index.json']) {
      body = 'old list';
      await worker.get(path);
      body = 'new list';
      expect(await (await worker.get(path))?.text()).toBe('new list');
    }
  });

  it('serves the last disc list offline', async () => {
    let network: (url: string) => Promise<Response> = online('the list');
    const worker = loadWorker('b', (url) => network(url));
    await worker.get('/disks/index.json');
    network = offline;
    expect(await (await worker.get('/disks/index.json'))?.text()).toBe('the list');
  });

  it('serves other files from the cache at once and refreshes them behind', async () => {
    let body = 'rom v1';
    const worker = loadWorker('b', () => Promise.resolve(new Response(body)));
    await worker.get('/disks/aurora.dsk');
    body = 'rom v2';
    expect(await (await worker.get('/disks/aurora.dsk'))?.text()).toBe('rom v1');
    expect(await (await worker.get('/disks/aurora.dsk'))?.text()).toBe('rom v2');
  });

  it('leaves llms.txt to the network', async () => {
    const worker = loadWorker('b', online('text'));
    expect(await worker.get('/llms.txt')).toBeUndefined();
  });
});

describe('the build id of the service worker', () => {
  it('changes with the page or an asset, not with the order of the assets', () => {
    const id = buildId('1.5.0', '<html>', ['index-a.js', 'index-b.css']);
    expect(id).toMatch(/^1\.5\.0-[0-9a-f]{12}$/);
    expect(buildId('1.5.0', '<html>', ['index-b.css', 'index-a.js'])).toBe(id);
    expect(buildId('1.5.0', '<html>', ['index-c.js', 'index-b.css'])).not.toBe(id);
    expect(buildId('1.5.0', '<html lang>', ['index-a.js', 'index-b.css'])).not.toBe(id);
  });

  it('is written in the worker, which must have the line to stamp', () => {
    expect(stampServiceWorker(SOURCE, '1.5.0-abc')).toContain("const BUILD = '1.5.0-abc';");
    expect(() => stampServiceWorker('const CACHE = 1;', 'x')).toThrow(/BUILD/);
  });
});
