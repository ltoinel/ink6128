import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { diskDirectory, listDiskImages, serveDisk } from '../scripts/disk-server';

/** Minimal stand-in for http.ServerResponse that records what was sent. */
class FakeResponse {
  statusCode = 200;
  headers: Record<string, string> = {};
  body: Buffer | string | undefined;
  setHeader(name: string, value: string): void {
    this.headers[name.toLowerCase()] = value;
  }
  end(body?: Buffer | string): void {
    this.body = body;
  }
}

describe('disk directory server', () => {
  let directory: string;

  const request = (url: string): FakeResponse | undefined => {
    const res = new FakeResponse();
    return serveDisk(directory, url, res as unknown as ServerResponse) ? res : undefined;
  };

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'ink6128-disks-'));
    writeFileSync(join(directory, 'b-game.dsk'), 'BBB');
    writeFileSync(join(directory, 'A Game (1987).DSK'), 'AAA');
    writeFileSync(join(directory, 'README.md'), 'not a disk');
    mkdirSync(join(directory, 'nested.dsk'));
  });

  it('lists the .dsk images in name order, whatever the case of the extension', () => {
    expect(listDiskImages(directory)).toEqual(['A Game (1987).DSK', 'b-game.dsk', 'nested.dsk']);
  });

  it('lists nothing when the directory does not exist', () => {
    expect(listDiskImages(join(directory, 'missing'))).toEqual([]);
  });

  it('serves the listing as JSON', () => {
    const res = request('/disk/index.json');
    expect(res?.headers['content-type']).toBe('application/json');
    expect(JSON.parse(String(res?.body))).toContain('b-game.dsk');
  });

  it('serves an image by its URL-encoded name', () => {
    const res = request(`/disk/${encodeURIComponent('A Game (1987).DSK')}?v=1`);
    expect(res?.statusCode).toBe(200);
    expect(String(res?.body)).toBe('AAA');
  });

  it('refuses files that are not listed images, including path traversal', () => {
    expect(request('/disk/README.md')?.statusCode).toBe(404);
    expect(request('/disk/..%2Fpackage.json')?.statusCode).toBe(404);
    expect(request('/disk/../b-game.dsk')?.statusCode).toBe(404);
  });

  it('leaves other URLs to the next handler', () => {
    expect(request('/index.html')).toBeUndefined();
  });

  it('plugs into both the dev and the preview servers', () => {
    const plugin = diskDirectory(directory);
    const handlers: ((req: object, res: object, next: () => void) => void)[] = [];
    const server = { middlewares: { use: (h: (typeof handlers)[number]) => handlers.push(h) } };
    (plugin.configureServer as unknown as (s: typeof server) => void)(server);
    (plugin.configurePreviewServer as unknown as (s: typeof server) => void)(server);
    expect(handlers.length).toBe(2);

    let nextCalled = 0;
    const next = (): void => {
      nextCalled++;
    };
    const res = new FakeResponse();
    handlers[0]({ method: 'GET', url: '/disk/b-game.dsk' }, res, next);
    expect(String(res.body)).toBe('BBB');
    handlers[0]({ method: 'POST', url: '/disk/b-game.dsk' }, new FakeResponse(), next);
    handlers[1]({ method: 'GET', url: '/' }, new FakeResponse(), next);
    handlers[1]({ method: 'GET' }, new FakeResponse(), next);
    expect(nextCalled).toBe(3);
  });
});
