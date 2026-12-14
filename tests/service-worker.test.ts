import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildId, listFiles, stampServiceWorker } from '../scripts/service-worker';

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
function loadWorker(build: string, network: (url: string) => Promise<Response>, assets: string[] = []) {
  const handlers = new Map<string, Handler>();
  const caches = new FakeCaches();
  runInNewContext(stampServiceWorker(SOURCE, build, assets), {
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

  it("precaches the page's bundled assets, which the old worker may have fetched into its own cache", async () => {
    const worker = loadWorker('2', online('x'), ['./assets/index-new.js', './assets/audio-worklet-new.js']);
    const old = await worker.caches.open('ink6128-1');
    await old.add('./assets/index-new.js');
    await worker.run('install', {});
    await worker.run('activate', {});
    const cache = worker.caches.stores.get('ink6128-2');
    expect(cache?.has(`${ORIGIN}/assets/index-new.js`)).toBe(true);
    expect(cache?.has(`${ORIGIN}/assets/audio-worklet-new.js`)).toBe(true);
    expect(worker.caches.stores.has('ink6128-1')).toBe(false);
  });

  it('leaves llms.txt to the network', async () => {
    const worker = loadWorker('b', online('text'));
    expect(await worker.get('/llms.txt')).toBeUndefined();
  });
});

describe('the build id of the service worker', () => {
  const files = [
    { path: 'index.html', content: '<html>' },
    { path: 'assets/index-a.js', content: 'js' },
    { path: 'disks/aurora.dsk', content: new Uint8Array([1, 2, 3]) },
  ];

  it('changes with the content of any file the worker serves, not with their order', () => {
    const id = buildId('1.5.0', files);
    expect(id).toMatch(/^1\.5\.0-[0-9a-f]{12}$/);
    expect(buildId('1.5.0', [...files].reverse())).toBe(id);
    // Same names, a disc changed: a new cache, or the old disc would be served.
    const disc = { path: 'disks/aurora.dsk', content: new Uint8Array([1, 2, 4]) };
    expect(buildId('1.5.0', [files[0], files[1], disc])).not.toBe(id);
    for (const path of ['roms/cpc6128.rom', 'basic/index.json', 'disks/aurora.png'])
      expect(buildId('1.5.0', [...files, { path, content: 'x' }])).not.toBe(id);
    expect(buildId('1.5.0', [{ path: 'index.html', content: '<html lang>' }, ...files.slice(1)])).not.toBe(
      id,
    );
    expect(buildId('1.5.1', files)).not.toBe(id);
  });

  it('leaves out the worker itself and the files for crawlers', () => {
    const id = buildId('1.5.0', files);
    for (const path of ['sw.js', 'llms.txt', 'llms-full.txt'])
      expect(buildId('1.5.0', [...files, { path, content: 'changes' }])).toBe(id);
  });

  it('lists the built files with their paths', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ink6128-sw-'));
    try {
      mkdirSync(join(dir, 'assets'));
      writeFileSync(join(dir, 'index.html'), '');
      writeFileSync(join(dir, 'assets', 'index-a.js'), '');
      expect(listFiles(dir)).toEqual(['assets/index-a.js', 'index.html']);
      expect(listFiles(join(dir, 'none'))).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it('is written in the worker with the assets, which must have the lines to stamp', () => {
    const stamped = stampServiceWorker(SOURCE, '1.5.0-abc', ['./assets/b.js', './assets/a.css']);
    expect(stamped).toContain("const BUILD = '1.5.0-abc';");
    expect(stamped).toContain('const ASSETS = ["./assets/a.css","./assets/b.js"];');
    expect(() => stampServiceWorker('const CACHE = 1;', 'x')).toThrow(/BUILD/);
    expect(() => stampServiceWorker("const BUILD = 'dev';", 'x')).toThrow(/ASSETS/);
  });
});
