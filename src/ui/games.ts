/**
 * The Disks screen: the games built from games/ shown as 3" discs with their
 * picture on the label. A click puts the disc in drive A, restarts the CPC
 * and types the command that starts it.
 */
import { t } from '../i18n/i18n';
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
const GAMES_URL = 'games/';

export interface GameHost {
  /** Puts a disc in drive A. */
  insert(disk: DiskImage, name: string): void;
  /** Restarts the CPC, then types this command once BASIC is ready. */
  boot(command: string): void;
  flash(text: string): void;
}

/** The games next to the page; none when they were not built. */
export async function loadGameList(base = GAMES_URL): Promise<GameListing[]> {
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
export async function launchGame(game: GameListing, host: GameHost, base = GAMES_URL): Promise<void> {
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
function floppy(game: GameListing, base: string): HTMLButtonElement {
  const disc = make('button', 'floppy');
  disc.type = 'button';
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

/** Fills the Disks screen; returns false when there is no game to show. */
export async function bindGames(root: HTMLElement, host: GameHost, base = GAMES_URL): Promise<boolean> {
  const games = await loadGameList(base);
  const shelf = root.querySelector<HTMLElement>('.game-shelf');
  if (!shelf || games.length === 0) return false;
  shelf.replaceChildren(
    ...games.map((game) => {
      const card = make('figure', 'game');
      const disc = floppy(game, base);
      disc.addEventListener('click', () => {
        disc.classList.remove('inserting');
        disc.getBoundingClientRect(); // a reflow restarts the animation
        disc.classList.add('inserting');
        launchGame(game, host, base).catch((error: unknown) => {
          host.flash(`${game.title}: ${error instanceof Error ? error.message : String(error)}`);
        });
      });
      const caption = make('figcaption', 'game-caption');
      caption.append(make('strong', '', game.title), make('span', '', game.tagline));
      card.append(disc, caption);
      return card;
    }),
  );
  return true;
}
