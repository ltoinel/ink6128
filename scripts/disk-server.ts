import { readdirSync, readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';

/** URL prefix under which the disk directory is published. */
export const DISK_URL = '/disk/';
const INDEX = 'index.json';

/** The .dsk images of a directory, sorted by name. */
export function listDiskImages(directory: string): string[] {
  try {
    return readdirSync(directory)
      .filter((name) => name.toLowerCase().endsWith('.dsk'))
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return []; // no disk directory: nothing to insert
  }
}

/**
 * Handles GET /disk/index.json (the list of images) and GET /disk/<image>.
 * Only names from the listing are served, so no path can escape the directory.
 */
export function serveDisk(directory: string, url: string, res: ServerResponse): boolean {
  if (!url.startsWith(DISK_URL)) return false;
  const name = decodeURIComponent(url.slice(DISK_URL.length).split('?')[0]);
  const images = listDiskImages(directory);
  if (name === INDEX) {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(images));
    return true;
  }
  if (!images.includes(name)) {
    res.statusCode = 404;
    res.end('Not found');
    return true;
  }
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-store');
  res.end(readFileSync(join(directory, name)));
  return true;
}

/**
 * Vite plugin publishing the local disk/ directory to the dev and preview
 * servers. Disk images are never copied into the production build: they are
 * usually commercial software that must not end up on a public site.
 */
export function diskDirectory(directory = 'disk'): Plugin {
  const root = resolve(directory);
  const middleware = (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    if (req.method !== 'GET' || !serveDisk(root, req.url ?? '', res)) next();
  };
  return {
    name: 'ink6128-disk-directory',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}
