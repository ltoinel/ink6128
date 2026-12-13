/**
 * The keys of a tab bar, as the WAI-ARIA Authoring Practices "Tabs" pattern
 * describes them: the arrows move to the previous or next tab, wrapping
 * round, Home and End to the first and last. Kept apart from the DOM so that
 * it is tested in Node; src/ui/tabs.ts and the BASIC editor's file panel
 * (src/ui/basic-editor.ts) follow it.
 */

/** The tab to select after a key, from the one selected and the number of tabs shown; undefined for other keys. */
export function tabAfterKey(key: string, index: number, count: number): number | undefined {
  if (count === 0) return undefined;
  const from = Math.max(index, 0);
  switch (key) {
    case 'ArrowRight':
      return (from + 1) % count;
    case 'ArrowLeft':
      return (from - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return undefined;
  }
}
