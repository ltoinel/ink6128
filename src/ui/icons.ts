/**
 * Line icons drawn on a 24x24 grid (stroke style, like Lucide/Feather),
 * inlined so the page needs no icon font or extra request.
 */
const PATHS = {
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"/>',
  code: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>',
  disks:
    '<rect x="4" y="2" width="16" height="20" rx="1.5"/><rect x="10" y="4" width="4" height="5" rx="2"/><circle cx="12" cy="12" r="1.5"/><path d="M6 16h12v6H6z"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
  rewind: '<path d="M11 19 2 12l9-7zM22 19l-9-7 9-7z"/>',
  pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
  play: '<path d="M6 4l14 8-14 8z"/>',
  reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  'sound-on': '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
  'sound-off': '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="m22 9-6 6M16 9l6 6"/>',
  drive:
    '<rect x="2" y="7" width="20" height="10" rx="2"/><path d="M6 12h9"/><circle cx="18" cy="12" r=".5"/>',
  joystick:
    '<path d="M6 12h4M8 10v4"/><circle cx="15" cy="13" r="1"/><circle cx="18" cy="11" r="1"/>' +
    '<path d="M17.3 5H6.7a4 4 0 0 0-4 3.6l-.7 6.6A3 3 0 0 0 5 18.5c1 0 2-.5 2.6-1.4L9 15h6l1.4 2.1' +
    'c.6.9 1.6 1.4 2.6 1.4a3 3 0 0 0 3-3.3l-.7-6.6A4 4 0 0 0 17.3 5z"/>',
  bug:
    '<path d="M8 2l1.9 1.9M16 2l-1.9 1.9M9 7.1V6a3 3 0 1 1 6 0v1.1"/>' +
    '<path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6zM12 20v-9"/>' +
    '<path d="M6 13H2M22 13h-4M6.5 8.5 3 6M17.5 8.5 21 6M6.5 17.5 3 20M17.5 17.5 21 20"/>',
  crt: '<rect x="2" y="4" width="20" height="14" rx="3"/><path d="M5 8h14M5 11h14M5 14h14M9 21h6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M10 13l-2 2 2 2M14 13l2 2-2 2"/>',
  book: '<path d="M2 4h7a3 3 0 0 1 3 3v14a2 2 0 0 0-2-2H2zM22 4h-7a3 3 0 0 0-3 3v14a2 2 0 0 1 2-2h8z"/>',
  bookmark: '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
  save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5M12 15V3"/>',
  fullscreen:
    '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
  keyboard:
    '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
  leaveFullscreen:
    '<path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3"/>',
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

/** A compact cassette: label window, two reels that turn while the tape plays. */
const TAPE =
  '<svg viewBox="0 0 36 26" width="31" height="22" aria-hidden="true">' +
  '<rect x="1" y="1" width="34" height="24" rx="2.5" fill="#1d2133" stroke="#3a4170"/>' +
  '<rect x="4" y="3.5" width="28" height="13" rx="1.5" fill="#f3efe0"/>' +
  '<rect x="9" y="7" width="18" height="6.5" rx="3.2" fill="#1d2133"/>' +
  '<g class="reel"><circle cx="12.5" cy="10.2" r="2.4" fill="#b9bfcc"/><path d="M12.5 8.4v3.6M10.7 10.2h3.6" stroke="#1d2133" stroke-width=".9"/></g>' +
  '<g class="reel"><circle cx="23.5" cy="10.2" r="2.4" fill="#b9bfcc"/><path d="M23.5 8.4v3.6M21.7 10.2h3.6" stroke="#1d2133" stroke-width=".9"/></g>' +
  '<path d="M8 25l2.5-5h15l2.5 5" fill="#2a3050" stroke="#3a4170"/>' +
  '<rect x="5" y="4.5" width="5" height="2" rx=".5" fill="#ff3d7f"/>' +
  '</svg>';

/** A save state: the CPC monitor with a snapshot "bookmark" on it. */
const STATE =
  '<svg viewBox="0 0 32 30" width="27" height="25" aria-hidden="true">' +
  '<rect x="1" y="1" width="30" height="21" rx="3" fill="#1d2133" stroke="#3a4170"/>' +
  '<rect x="4" y="4" width="24" height="15" rx="1.5" fill="#00006e"/>' +
  '<path d="M7 8h9M7 11h13M7 14h7" stroke="#ffff40" stroke-width="1.4"/>' +
  '<path d="M21 3h6v9l-3-2.2-3 2.2z" fill="#ffd23f" stroke="#1d2133" stroke-width=".8"/>' +
  '<path d="M11 22h10l1.5 5h-13z" fill="#2a3050" stroke="#3a4170"/>' +
  '</svg>';

const PICTURES: Partial<Record<string, string>> = { disc: DISC, tape: TAPE, state: STATE };

/** Draws every <span data-icon="name"> under root. */
export function renderIcons(root: ParentNode): void {
  for (const slot of Array.from(root.querySelectorAll<HTMLElement>('[data-icon]'))) {
    const name = slot.dataset.icon ?? '';
    const picture = PICTURES[name];
    if (picture !== undefined) slot.innerHTML = picture;
    else if (isIconName(name)) slot.innerHTML = svg(name);
  }
}

function setIcon(button: HTMLElement, icon: IconName): void {
  const slot = button.querySelector<HTMLElement>('[data-icon]');
  if (slot) {
    slot.dataset.icon = icon;
    slot.innerHTML = svg(icon);
  }
}

/** Changes the icon and the label of a button built as icon + .label. */
export function setButton(button: HTMLElement, icon: IconName, label: string): void {
  setIcon(button, icon);
  const text = button.querySelector('.label');
  if (text) text.textContent = label;
}

/**
 * Changes the icon, the accessible name and the tooltip of a button that
 * shows an icon only. The tooltip is the name unless it says more.
 */
export function setIconButton(button: HTMLElement, icon: IconName, name: string, title = name): void {
  setIcon(button, icon);
  button.setAttribute('aria-label', name);
  button.title = title;
}
