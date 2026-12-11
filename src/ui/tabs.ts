/**
 * The tab bar under the screen: one panel shown at a time (drives, tape,
 * states, debugger). The choice is remembered; a tab shows a light when its
 * panel has something loaded.
 */
import { settings } from './safe-storage';
import { tabAfterKey } from './tab-keys';

const TAB_KEY = 'ink6128-tab';

export class Tabs {
  private readonly tabs: HTMLElement[];
  private selected = '';
  /** Called when a panel is shown. */
  onSelect?: (name: string) => void;

  constructor(bar: HTMLElement, fallback: string) {
    this.tabs = Array.from(bar.querySelectorAll<HTMLElement>('[data-tab]'));
    for (const tab of this.tabs) {
      tab.addEventListener('click', () => {
        this.select(tab.dataset.tab ?? fallback);
      });
      const name = tab.dataset.tab ?? '';
      const panel = this.panel(name);
      if (!panel) continue;
      // The tabs pattern: each tab controls its panel, which is named by its tab.
      tab.id ||= `tab-${name}`;
      panel.id ||= `panel-${name}`;
      tab.setAttribute('aria-controls', panel.id);
      panel.setAttribute('aria-labelledby', tab.id);
      // The light follows the panel's "loaded" state.
      const sync = (): void => {
        tab.classList.toggle('loaded', panel.classList.contains('loaded'));
      };
      new MutationObserver(sync).observe(panel, { attributes: true, attributeFilter: ['class'] });
      sync();
    }
    bar.addEventListener('keydown', (event) => {
      const shown = this.tabs.filter((t) => !t.hidden);
      const index = shown.findIndex((t) => t.dataset.tab === this.selected);
      const to = tabAfterKey(event.key, index, shown.length);
      if (to === undefined) return;
      event.preventDefault();
      const next = shown[to];
      this.select(next.dataset.tab ?? fallback);
      next.focus();
    });
    const saved = settings.getItem(TAB_KEY);
    this.select(this.tabs.some((t) => t.dataset.tab === saved) && saved ? saved : fallback, false);
  }

  get current(): string {
    return this.selected;
  }

  /** The tab whose panel contains this element (for drops on a tab). */
  panelOf(element: Element): HTMLElement | undefined {
    const tab = element.closest<HTMLElement>('[data-tab]');
    return tab ? this.panel(tab.dataset.tab ?? '') : undefined;
  }

  select(name: string, remember = true): void {
    this.selected = name;
    for (const tab of this.tabs) {
      const active = tab.dataset.tab === name;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      const panel = this.panel(tab.dataset.tab ?? '');
      if (panel) panel.hidden = !active;
    }
    if (remember) settings.setItem(TAB_KEY, name);
    this.onSelect?.(name);
  }

  private panel(name: string): HTMLElement | undefined {
    return document.querySelector<HTMLElement>(`[data-panel="${name}"]`) ?? undefined;
  }
}
