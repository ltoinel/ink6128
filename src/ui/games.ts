/**
 * The Disks screen: the games built from games/ shown as 3" discs with their
 * picture on the label. A click puts the disc in drive A, restarts the CPC
 * and types the command that starts it.
 */
import { siteRoot, t } from '../i18n/i18n';
import { onLanguageChange } from './translate-page';
import { autostartCommand, parseDsk, type DiskImage } from '../disk/dsk';

/** One entry of games/index.json, written by npm run games. */
export interface GameListing {
  id: string;
  title: string;
  tagline: string;
  /** The label's paper colour (CSS). */
  labelColour: string;
  /** The disc and label picture, relative to the list. */
  disk: string;
  label: string;
}

/** Where npm run games writes the games, next to the page. */
const gamesUrl = (): string =>
  `${typeof location === 'undefined' ? './' : siteRoot(location.pathname)}games/`;
/** The query parameter of a shared link: ?disk=neonheat starts that game. */
export const DISK_PARAM = 'disk';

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
  /** Puts a disc in drive A. */
  insert(disk: DiskImage, name: string): void;
  /** Restarts the CPC, then types this command once BASIC is ready. */
  boot(command: string): void;
  flash(text: string): void;
}

/** The games next to the page; none when they were not built. */
export async function loadGameList(base = gamesUrl()): Promise<GameListing[]> {
  try {
    const response = await fetch(`${base}index.json`);
    if (!response.ok) return [];
    const list = (await response.json()) as unknown;
    return Array.isArray(list) ? (list as GameListing[]) : [];
  } catch {
    return [];
  }
}

/** Loads a game's disc and starts it. */
export async function launchGame(game: GameListing, host: GameHost, base = gamesUrl()): Promise<void> {
  const response = await fetch(`${base}${game.disk}`);
  if (!response.ok) throw new Error(`${game.disk}: ${response.status} ${response.statusText}`);
  const disk = parseDsk(new Uint8Array(await response.arrayBuffer()));
  const command = autostartCommand(disk);
  if (!command) throw new Error(`${game.disk} has no program to run`);
  host.insert(disk, game.disk);
  host.boot(command);
  host.flash(t('games.loading', { title: game.title }));
}

function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * A 3" disc as Amstrad made them: black ribbed case, the oval head window at
 * the top, the white hub in the middle, and the paper label across the bottom
 * with the game's name and picture.
 */
function floppy(game: GameListing, base: string): HTMLAnchorElement {
  const disc = make('a', 'floppy');
  disc.href = gameLink(game.id, location.search);
  disc.title = t('games.play', { title: game.title });
  const hub = make('span', 'floppy-hub');
  hub.append(make('span', 'floppy-spindle'));
  disc.append(
    make('span', 'floppy-protect'),
    make('span', 'floppy-window'),
    make('span', 'floppy-index'),
    hub,
    make('span', 'floppy-pin'),
    label(game, base),
  );
  return disc;
}

function label(game: GameListing, base: string): HTMLElement {
  const paper = make('span', 'floppy-label');
  paper.style.setProperty('--paper', game.labelColour);
  const head = make('span', 'label-head');
  const size = make('span', 'label-size', '3');
  size.append(make('span', 'label-arrow', '↑'));
  head.append(
    make('span', 'label-brand', 'Ink6128'),
    make('span', 'label-maker', 'GAMES FOR THE CPC 6128'),
    size,
  );
  const text = make('span', 'label-text');
  text.append(make('span', 'label-machine', 'CPC 6128 · DISC'), make('span', 'label-title', game.title));
  const picture = make('img', 'label-picture');
  picture.src = `${base}${game.label}`;
  picture.alt = '';
  picture.loading = 'lazy';
  const body = make('span', 'label-body');
  body.append(text, picture);
  paper.append(head, body, make('span', 'label-foot', 'SIDE A · INSERT THIS WAY UP · RUNS BY ITSELF'));
  return paper;
}

/** Fills the Disks screen; returns the games shown (none when there is no game). */
export async function bindGames(
  root: HTMLElement,
  host: GameHost,
  base = gamesUrl(),
): Promise<GameListing[]> {
  const games = await loadGameList(base);
  const shelf = root.querySelector<HTMLElement>('.game-shelf');
  if (!shelf || games.length === 0) return [];
  shelf.replaceChildren(
    ...games.map((game) => {
      const card = make('figure', 'game');
      const disc = floppy(game, base);
      disc.addEventListener('click', (event) => {
        // Ctrl/Cmd-click, middle click: open the shared link in a new tab instead.
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        disc.href = gameLink(game.id, location.search);
        history.replaceState(null, '', disc.href);
        disc.classList.remove('inserting');
        disc.getBoundingClientRect(); // a reflow restarts the animation
        disc.classList.add('inserting');
        launchGame(game, host, base).catch((error: unknown) => {
          host.flash(`${game.title}: ${error instanceof Error ? error.message : String(error)}`);
        });
      });
      const caption = make('figcaption', 'game-caption');
      const share = make('button', 'game-share', t('games.copyLink'));
      share.type = 'button';
      share.addEventListener('click', () => {
        const link = new URL(gameLink(game.id, location.search), location.href).href;
        navigator.clipboard.writeText(link).then(
          () => {
            host.flash(t('games.linkCopied'));
          },
          () => {
            host.flash(link);
          },
        );
      });
      onLanguageChange(() => {
        share.textContent = t('games.copyLink');
        disc.title = t('games.play', { title: game.title });
      });
      caption.append(make('strong', '', game.title), make('span', '', game.tagline), share);
      card.append(disc, caption);
      return card;
    }),
  );
  return games;
}
