/**
 * Line icons drawn on a 24x24 grid (stroke style, like Lucide/Feather),
 * inlined so the page needs no icon font or extra request.
 */
const PATHS = {
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/>',
  code: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>',
  pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
  play: '<path d="M6 4l14 8-14 8z"/>',
  reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  'sound-on': '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
  'sound-off': '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="m22 9-6 6M16 9l6 6"/>',
  joystick:
    '<path d="M6 12h4M8 10v4"/><circle cx="15" cy="13" r="1"/><circle cx="18" cy="11" r="1"/>' +
    '<path d="M17.3 5H6.7a4 4 0 0 0-4 3.6l-.7 6.6A3 3 0 0 0 5 18.5c1 0 2-.5 2.6-1.4L9 15h6l1.4 2.1' +
    'c.6.9 1.6 1.4 2.6 1.4a3 3 0 0 0 3-3.3l-.7-6.6A4 4 0 0 0 17.3 5z"/>',
  crt: '<rect x="2" y="4" width="20" height="14" rx="3"/><path d="M5 8h14M5 11h14M5 14h14M9 21h6"/>',
  fullscreen:
    '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
} as const;

export type IconName = keyof typeof PATHS;

/**
 * A 3-inch Amstrad CF2 disc, as used by the CPC 6128: dark case, paper
 * label at the top, metal shutter over the head window, write-protect hole.
 */
const DISC =
  '<svg viewBox="0 0 30 36" width="26" height="31" aria-hidden="true">' +
  '<rect x="1" y="1" width="28" height="34" rx="2.5" fill="#1d2133" stroke="#3a4170"/>' +
  '<rect x="4" y="3.5" width="22" height="11" rx="1" fill="#f3efe0"/>' +
  '<path d="M6.5 7h17M6.5 9.5h17M6.5 12h11" stroke="#c4b99a" stroke-width="1"/>' +
  '<rect x="20.5" y="5.5" width="4" height="3" rx=".5" fill="#ffd23f"/>' +
  '<rect x="8" y="19" width="14" height="14" rx="1" fill="#b9bfcc" stroke="#8d93a6"/>' +
  '<rect x="13" y="21" width="4" height="10" rx="1.5" fill="#1d2133"/>' +
  '<circle cx="4.5" cy="31" r="1.3" fill="#05071c"/>' +
  '<circle cx="25.5" cy="31" r="1.3" fill="#05071c"/>' +
  '</svg>';

function isIconName(name: string): name is IconName {
  return name in PATHS;
}

function svg(name: IconName): string {
  return (
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" ' +
    `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`
  );
}

/** Draws every <span data-icon="name"> under root. */
export function renderIcons(root: ParentNode): void {
  for (const slot of Array.from(root.querySelectorAll<HTMLElement>('[data-icon]'))) {
    const name = slot.dataset.icon ?? '';
    if (name === 'disc') slot.innerHTML = DISC;
    else if (isIconName(name)) slot.innerHTML = svg(name);
  }
}

/** Changes the icon and the label of a button built as icon + .label. */
export function setButton(button: HTMLElement, icon: IconName, label: string): void {
  const slot = button.querySelector<HTMLElement>('[data-icon]');
  if (slot) {
    slot.dataset.icon = icon;
    slot.innerHTML = svg(icon);
  }
  const text = button.querySelector('.label');
  if (text) text.textContent = label;
}
