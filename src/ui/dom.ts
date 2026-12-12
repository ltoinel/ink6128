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

/**
 * A new element with its class and, when given, its text and attributes.
 * Text goes in as text, never as HTML: names read from a file or a
 * translation cannot break the markup.
 */
export function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
  attributes: Readonly<Record<string, string | number>> = {},
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  return node;
}
