/**
 * The discs built next to the page (npm run disks): their list, the links
 * that share them, and how one is started. No DOM here; games.ts draws them.
 */
import { siteRoot, t } from '../i18n/i18n';
import { autostartCommand, parseDsk, type DiskImage } from '../disk/dsk';
import { parseSymbols, type SymbolTable } from '../cpc/symbols';
import { errorText, fetchOk } from './fetch';

/** One entry of disks/index.json, written by npm run disks. */
export interface GameListing {
  id: string;
  title: string;
  tagline: string;
  /** The label's paper colour (CSS). */
  labelColour: string;
  /** The disc and label picture, relative to the list. */
  disk: string;
  label: string;
  /** Its program's labels for the debugger (<id>.sym.json), for a disc assembled from Z80 sources. */
  symbols?: string;
}

/** Where npm run disks writes the discs, next to the page. */
export const gamesUrl = (): string =>
  `${typeof location === 'undefined' ? './' : siteRoot(location.pathname)}disks/`;
/** The query parameter of a shared link: ?disk=neonheat starts that game. */
const DISK_PARAM = 'disk';
const LISTING_FIELDS = ['id', 'title', 'tagline', 'labelColour', 'disk', 'label'] as const;
/** Fields a game cannot do without; the others may be empty. */
const REQUIRED_FIELDS = ['id', 'title', 'disk'] as const;

/**
 * The address that opens the emulator with this game running. The machine's
 * parameters (CRTC type…) are kept; the language is left out, so whoever opens
 * the link gets their own.
 */
export function gameLink(id: string, search: string): string {
  const params = new URLSearchParams(search);
  params.delete('lang');
  params.set(DISK_PARAM, id);
  return `?${params.toString()}#emulator`;
}

/** The game a shared link asks for (?disk=), if there is one by that name. */
export function sharedGame(games: readonly GameListing[], search: string): GameListing | undefined {
  const id = new URLSearchParams(search).get(DISK_PARAM);
  return id === null ? undefined : games.find((game) => game.id === id);
}

export interface GameHost {
  /** Puts a disc in drive A; false when the user kept the modified disc that was in it. */
  insert(disk: DiskImage, name: string): boolean;
  /** Restarts the CPC, then types this command once BASIC is ready. */
  boot(command: string): void;
  flash(text: string): void;
  /** The game was put in drive A and is starting, with its program's labels when it has some. */
  started?(game: GameListing, symbols?: SymbolTable): void;
}

function isListing(entry: unknown): entry is GameListing {
  if (typeof entry !== 'object' || entry === null) return false;
  const fields = entry as Record<string, unknown>;
  return (
    LISTING_FIELDS.every((field) => typeof fields[field] === 'string') &&
    REQUIRED_FIELDS.every((field) => fields[field] !== '') &&
    ['undefined', 'string'].includes(typeof fields.symbols)
  );
}

/** The well-formed entries of a disks/index.json; the others are skipped. */
export function parseGameList(list: unknown): GameListing[] {
  if (!Array.isArray(list)) return [];
  const games: GameListing[] = [];
  list.forEach((entry: unknown, i) => {
    if (isListing(entry)) games.push(entry);
    else console.warn(`Skipping entry ${i} of the game list: not a valid game`, entry);
  });
  return games;
}

/** HTTP's "not found": the games were not built (npm run disks), which is no error. */
const NOT_FOUND = 404;

/**
 * The games next to the page; none when they were not built. A list that
 * cannot be read (the network, a broken index.json) gives none too, and says
 * why in the console.
 */
export async function loadGameList(base = gamesUrl()): Promise<GameListing[]> {
  try {
    const response = await fetch(`${base}index.json`);
    if (response.status === NOT_FOUND) return [];
    if (!response.ok)
      throw new Error(`${base}index.json: ${response.status} ${response.statusText}`.trimEnd());
    return parseGameList(await response.json());
  } catch (error) {
    console.warn(`No games: ${errorText(error)}`);
    return [];
  }
}

/** Loads a game's disc and starts it; `cache: 'no-cache'` fetches a disc that was just rebuilt. */
export async function launchGame(
  game: GameListing,
  host: GameHost,
  base = gamesUrl(),
  cache: RequestCache = 'default',
): Promise<void> {
  const response = await fetchOk(`${base}${game.disk}`, { cache });
  const disk = parseDsk(new Uint8Array(await response.arrayBuffer()));
  const command = autostartCommand(disk);
  if (!command) throw new Error(`${game.disk} has no program to run`);
  // The user kept the disc in drive A: the game is not started on it.
  if (!host.insert(disk, game.disk)) return;
  host.boot(command);
  host.flash(t('games.loading', { title: game.title }));
  host.started?.(game, await loadSymbols(game, base, cache));
}

/**
 * The labels the debugger names addresses with: those of the game the page
 * started, while its disc is still in drive A. Another disc (one of the user's,
 * a BASIC disc) has none, and the debugger shows bare addresses as before.
 */
export function symbolsInUse(
  started: Pick<GameListing, 'disk'> | undefined,
  symbols: SymbolTable | undefined,
  driveA: string | undefined,
): SymbolTable | undefined {
  return started !== undefined && driveA === started.disk ? symbols : undefined;
}

/**
 * A game's labels for the debugger; none when it has no symbols file or the
 * file cannot be read (the game runs all the same, the debugger shows addresses).
 */
export async function loadSymbols(
  game: GameListing,
  base = gamesUrl(),
  cache: RequestCache = 'default',
): Promise<SymbolTable | undefined> {
  if (!game.symbols) return undefined;
  try {
    const response = await fetch(`${base}${game.symbols}`, { cache });
    return response.ok ? parseSymbols(await response.json()) : undefined;
  } catch {
    return undefined;
  }
}
