import { basicSource, writeFile } from '../disk/amsdos';
import type { DiskImage } from '../disk/dsk';
import { createBlankDisk, serializeDsk } from '../disk/dsk-writer';
import { child, errorText, onActions } from './dom';
import { download } from './storage';

/** The listing is kept in the browser between visits. */
const DRAFT_KEY = 'ink6128-basic-draft';
const DEFAULT_LISTING = `10 MODE 1: INK 0,1: INK 1,24
20 PRINT "Hello from Ink6128!"
30 FOR i = 1 TO 10: PRINT i;: NEXT
`;

export interface BasicEditorActions {
  /** Puts the generated disc in drive A. */
  insert(disk: DiskImage, name: string): void;
  /** Types text on the CPC keyboard. */
  type(text: string): void;
}

/**
 * Turns a BASIC listing written in the page into a disc: the program is
 * stored as an ASCII file, so RUN"NAME loads it as on a real CPC.
 */
export function bindBasicEditor(root: HTMLElement, actions: BasicEditorActions): void {
  const source = child(root, 'textarea', HTMLTextAreaElement);
  const nameInput = child(root, 'input[name=filename]', HTMLInputElement);
  const message = child(root, '.editor-message');
  source.value = localStorage.getItem(DRAFT_KEY) ?? DEFAULT_LISTING;
  source.addEventListener('input', () => {
    localStorage.setItem(DRAFT_KEY, source.value);
  });
  // Keys typed in the editor are for the editor, not for the CPC.
  for (const type of ['keydown', 'keyup', 'paste'] as const) {
    root.addEventListener(type, (event) => {
      event.stopPropagation();
    });
  }

  const build = (): { disk: DiskImage; file: string } | undefined => {
    try {
      const name = (nameInput.value.trim() || 'PROGRAM').toUpperCase();
      const file = name.includes('.') ? name : `${name}.BAS`;
      const disk = createBlankDisk();
      writeFile(disk, file, basicSource(source.value));
      message.textContent = '';
      return { disk, file };
    } catch (error) {
      message.textContent = errorText(error);
      return undefined;
    }
  };
  onActions(root, {
    'insert-run': () => {
      const built = build();
      if (!built) return;
      actions.insert(built.disk, `${built.file.split('.')[0].toLowerCase()}.dsk`);
      actions.type(`RUN"${built.file}\n`);
    },
    download: () => {
      const built = build();
      if (built) download(serializeDsk(built.disk), `${built.file.split('.')[0].toLowerCase()}.dsk`);
    },
    type: () => {
      actions.type(
        `NEW\n${new TextDecoder('latin1').decode(basicSource(source.value)).replaceAll('\r', '')}`,
      );
    },
  });
}
