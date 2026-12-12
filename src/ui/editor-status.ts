/**
 * What the BASIC editor's status bar and file panel show (issue #88): where
 * the cursor is, how many rows the listing has, and which tab of the panel is
 * open. DOM-free, so that it is tested; src/ui/basic-editor.ts draws it.
 */

/** The tabs of the file panel, in their order on the page. */
export const EDITOR_TABS = ['disc', 'browser', 'examples'] as const;
export type EditorTab = (typeof EDITOR_TABS)[number];
/** A first visit opens the examples: something to run before there is a disc or a kept listing. */
export const DEFAULT_TAB: EditorTab = 'examples';

/** The tab kept from the last visit, or the default one when the value is not a tab. */
export function readTab(value: string | null): EditorTab {
  return EDITOR_TABS.find((tab) => tab === value) ?? DEFAULT_TAB;
}

/** The keys that move between tabs, as the WAI-ARIA tabs pattern has them: arrows wrap, Home and End jump. */
export function nextTab(current: EditorTab, key: string): EditorTab | undefined {
  const at = EDITOR_TABS.indexOf(current);
  const last = EDITOR_TABS.length - 1;
  switch (key) {
    case 'ArrowRight':
      return EDITOR_TABS[at === last ? 0 : at + 1];
    case 'ArrowLeft':
      return EDITOR_TABS[at === 0 ? last : at - 1];
    case 'Home':
      return EDITOR_TABS[0];
    case 'End':
      return EDITOR_TABS[last];
    default:
      return undefined;
  }
}

/** The rows of the text area: it does not wrap, so a row ends at each line break, the last one included. */
export function rowCount(text: string): number {
  let rows = 1;
  for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) rows++;
  return rows;
}

/** The end of a selection the cursor sits at: the start when it was made backwards. */
export function caretOffset(start: number, end: number, direction: string | null): number {
  return direction === 'backward' ? start : end;
}

/** The row and the column of an offset in the text, both counted from 1 as the status bar shows them. */
export function caretPlace(text: string, offset: number): { row: number; column: number } {
  const before = text.slice(0, Math.max(0, Math.min(offset, text.length)));
  const lineStart = before.lastIndexOf('\n') + 1;
  return { row: rowCount(before), column: before.length - lineStart + 1 };
}
