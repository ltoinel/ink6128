/** The few DOM helpers the panels share. */

type ElementType<T extends HTMLElement> = new () => T;

/** The element with this id; the page is broken without it. */
export function byId<T extends HTMLElement = HTMLElement>(id: string, type?: ElementType<T>): T {
  const found = document.getElementById(id);
  if (!(found instanceof (type ?? HTMLElement))) throw new Error(`Missing element #${id}`);
  return found as T;
}

/** The first element under root matching selector; the panel is broken without it. */
export function child<T extends HTMLElement = HTMLElement>(
  root: ParentNode,
  selector: string,
  type?: ElementType<T>,
): T {
  const found = root.querySelector(selector);
  if (!(found instanceof (type ?? HTMLElement))) throw new Error(`Missing ${selector}`);
  return found as T;
}

/** Runs each handler on a click of the [data-action] button of that name under root. */
export function onActions(root: ParentNode, handlers: Record<string, () => void>): void {
  for (const [action, handler] of Object.entries(handlers)) {
    child(root, `[data-action=${action}]`).addEventListener('click', handler);
  }
}

/**
 * Binds the hidden file input under root: the file chosen goes to onFile.
 * Returns the function that opens the file chooser.
 */
export function bindFileInput(root: ParentNode, onFile: (file: File) => void): () => void {
  const input = child(root, 'input[type=file]', HTMLInputElement);
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (file) onFile(file);
    // The same file can be chosen again.
    input.value = '';
  });
  return () => {
    input.click();
  };
}

/** The message of an error, whatever was thrown. */
export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
