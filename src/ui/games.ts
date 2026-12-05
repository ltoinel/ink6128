/**
 * The Games tab: the games built from games/ shown as 3" discs with their
 * picture on the label. A click puts the disc in drive A, restarts the CPC
 * and types the command that starts it.
 */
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
  host.flash(`Loading ${game.title}…`);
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

/** A 3" disc: the metal shutter at the top, the label with the game's picture and name below. */
function floppy(game: GameListing, base: string): HTMLButtonElement {
  const disc = make('button', 'floppy');
  disc.type = 'button';
  disc.title = `Play ${game.title}`;
  const label = make('span', 'floppy-label');
  label.style.setProperty('--paper', game.labelColour);
  const picture = make('img', 'floppy-picture');
  picture.src = `${base}${game.label}`;
  picture.alt = game.title;
  picture.loading = 'lazy';
  label.append(picture, make('span', 'floppy-title', game.title), make('span', 'floppy-side', 'Side A'));
  const shutter = make('span', 'floppy-shutter');
  shutter.append(make('span', 'floppy-slot'));
  disc.append(make('span', 'floppy-notch'), shutter, label);
  return disc;
}

/** Fills the Games panel; returns false when there is no game to show. */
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
