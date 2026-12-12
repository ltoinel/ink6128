/**
 * The page's screens and which one the URL hash shows. DOM-free: the page
 * (src/main.ts) gives a ViewHost that hides and shows the elements.
 */

export const VIEWS = ['emulator', 'disks', 'editor', 'help'] as const;
export type View = (typeof VIEWS)[number];

/** The event a screen's element receives when the router shows it (the editor lists drive A then). */
export const VIEW_SHOWN = 'viewshown';

/** The screen a URL hash shows: #help-keyboard is an anchor inside help, anything unknown is the emulator. */
export function viewOfHash(hash: string): View {
  return VIEWS.find((view) => hash.startsWith(`#${view}`)) ?? 'emulator';
}

/** What the router does to the page. */
export interface ViewHost {
  /** The URL hash, with its #. */
  readonly hash: string;
  /** Writes the hash without a history entry and without a hashchange event. */
  replaceHash(hash: string): void;
  /** Shows this screen and hides the others. */
  display(view: View): void;
  /** Gives the focus to the screen (the CPC screen, or the heading of the others). */
  focus(view: View): void;
  /** Scrolls to the element with this id, when there is one. */
  scrollTo(id: string): void;
}

/** Shows one screen of the page at a time; the URL hash (#emulator, #editor) remembers it. */
export class ViewRouter {
  private shown: View;

  constructor(private readonly host: ViewHost) {
    this.shown = viewOfHash(host.hash);
  }

  /** The screen on show. */
  get current(): View {
    return this.shown;
  }

  /** Shows the screen the hash names when the page opens. */
  start(): void {
    this.show(viewOfHash(this.host.hash));
  }

  /** Shows a screen, and writes it in the hash unless the hash already points into it. */
  show(view: View): void {
    if (!this.host.hash.startsWith(`#${view}`)) this.host.replaceHash(`#${view}`);
    this.host.display(view);
    this.shown = view;
  }

  /**
   * The CPC has started: on the Emulator screen, the CPC screen takes the focus so
   * that keys reach the CPC without a click, unless the user has meanwhile put the
   * focus somewhere else (a link, a button) while the ROMs were loading.
   */
  machineStarted(focusTaken: boolean): void {
    if (this.shown === 'emulator' && !focusTaken) this.host.focus('emulator');
  }

  /** The hash changed (a link of the top bar, an anchor of the help, Back). */
  hashChanged(): void {
    const hash = this.host.hash;
    const previous = this.shown;
    const view = viewOfHash(hash);
    this.show(view);
    if (hash.length > 1) this.host.scrollTo(hash.slice(1));
    // A screen chosen from the top bar: the focus goes to it, so that the keyboard
    // and screen reader carry on from there (the editor already focuses its listing).
    if (view !== previous && hash === `#${view}` && view !== 'editor') this.host.focus(view);
  }
}
