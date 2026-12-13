import { t } from '../i18n/i18n';
import { errorText } from './fetch';

/** What a file opened or dropped on the page is, by its extension. */
export type FileKind = 'snapshot' | 'tape' | 'disc' | 'unknown';

/**
 * .sna is a snapshot, .cdt and .tzx a tape, .dsk a disc. Anything else (a
 * picture, an archive, a listing) is refused before it reaches a drive.
 */
export function fileKind(name: string): FileKind {
  const lower = name.toLowerCase();
  if (lower.endsWith('.sna')) return 'snapshot';
  if (lower.endsWith('.cdt') || lower.endsWith('.tzx')) return 'tape';
  if (lower.endsWith('.dsk')) return 'disc';
  return 'unknown';
}

/**
 * Files dropped or chosen together: the discs go in one drive as a set
 * (a game on several discs), each of the others is opened on its own.
 */
export function splitDropped<T extends { readonly name: string }>(
  files: readonly T[],
): { discs: T[]; others: T[] } {
  const discs = files.filter((file) => fileKind(file.name) === 'disc');
  return { discs, others: files.filter((file) => !discs.includes(file)) };
}

/**
 * A file read for a drive or the tape deck: the disc or tape it holds, or why
 * it was refused. A refused file changes nothing: the medium already in the
 * drive or the deck stays there, and so does its copy saved in the browser.
 */
export type Opened<T> = { medium: T } | { refused: string };

const MEGABYTE = 1024 * 1024;

/**
 * The largest file read for each kind, far above real ones, so that a file
 * dropped by mistake (a video, a PC disc image) is refused before it is read
 * into memory. A double-sided extended .DSK of 84 tracks is about 1 MB, a
 * .SNA at most 128K of memory and its header, and a long multi-load .CDT a
 * few MB.
 */
export const MAX_FILE_BYTES: Readonly<Record<Exclude<FileKind, 'unknown'>, number>> = {
  disc: 8 * MEGABYTE,
  tape: 16 * MEGABYTE,
  snapshot: MEGABYTE,
};

/**
 * Reads a file and parses it, catching anything that goes wrong on the way.
 * A file larger than maxBytes is refused unread.
 */
export async function openMedium<T>(
  file: Blob,
  parse: (bytes: Uint8Array) => T,
  maxBytes = Infinity,
): Promise<Opened<T>> {
  if (file.size > maxBytes)
    return { refused: t('file.tooLarge', { limit: Math.round(maxBytes / MEGABYTE) }) };
  try {
    return { medium: parse(new Uint8Array(await file.arrayBuffer())) };
  } catch (error) {
    return { refused: errorText(error) };
  }
}

/**
 * Opens a file for a drive, the tape deck or a snapshot. A refused one is
 * reported through notify, naming the file and the reason, and gives
 * undefined: the caller then leaves everything as it was.
 */
export async function openOrReport<T>(
  file: Blob & { readonly name: string },
  parse: (bytes: Uint8Array) => T,
  maxBytes: number,
  notify: (text: string) => void,
): Promise<T | undefined> {
  const opened = await openMedium(file, parse, maxBytes);
  if ('medium' in opened) return opened.medium;
  notify(t('file.refused', { name: file.name, reason: opened.refused }));
  return undefined;
}

/** The name of a snapshot saved to the computer: the moment it was taken, usable as a file name on any system. */
export function snapshotFileName(when: Date): string {
  return `ink6128-${when.toISOString().slice(0, 19).replace(/:/g, '-')}.sna`;
}
