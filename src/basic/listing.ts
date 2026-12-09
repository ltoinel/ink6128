import { FILE_TYPE, fileContents } from '../disk/amsdos';
import { detokenize, PROGRAM_START } from './detokenize';

/** Bits 1-3 of the header's type byte: the file type; bit 0: protected. */
const TYPE_MASK = 0x0e;
const PROTECTED = 0x01;

/**
 * The listing of a BASIC file read from the disc (header included), as LIST
 * shows it: a tokenised program (SAVE"NAME") is turned back into text, an
 * ASCII file (SAVE"NAME",A) is read as it is. Lines end with \n.
 */
export function readListing(file: Uint8Array): string {
  const { header, data } = fileContents(file);
  if (!header) {
    const text = Array.from(data, (code) => String.fromCharCode(code)).join('');
    return text.replaceAll('\r\n', '\n').replaceAll('\r', '\n');
  }
  if (header.type & PROTECTED)
    throw new Error('This program is protected (SAVE"NAME",P): it cannot be listed');
  if ((header.type & TYPE_MASK) !== FILE_TYPE.basic) throw new Error('Not a BASIC program');
  const lines = detokenize(data, header.load || PROGRAM_START);
  return lines.map((line) => `${line}\n`).join('');
}
