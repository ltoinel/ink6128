/**
 * The Disks screen: the discs built from disks/ shown as 3" discs with their
 * picture on the label. A click puts the disc in drive A, restarts the CPC
 * and types the command that starts it.
 */
import { t } from '../i18n/i18n';
import { errorText } from './fetch';
import { gamesUrl, gameLink, launchGame, loadGameList, type GameHost, type GameListing } from './game-list';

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
  const machine = make('span', 'label-machine', 'CPC 6128 · DISC');
  text.append(machine, make('span', 'label-title', game.title));
  const picture = make('img', 'label-picture');
  picture.src = `${base}${game.label}`;
  picture.alt = '';
  picture.loading = 'lazy';
  const body = make('span', 'label-body');
  body.append(text, picture);
  const foot = make('span', 'label-foot', 'SIDE A · INSERT THIS WAY UP · RUNS BY ITSELF');
  // What is printed round the title is decoration: the link is named by the game's title alone.
  for (const decoration of [head, machine, foot]) decoration.setAttribute('aria-hidden', 'true');
  paper.append(head, body, foot);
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
          host.flash(`${game.title}: ${errorText(error)}`);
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
      caption.append(make('strong', '', game.title), make('span', '', game.tagline), share);
      card.append(disc, caption);
      return card;
    }),
  );
  return games;
}
