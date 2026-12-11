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
 * A file read for a drive or the tape deck: the disc or tape it holds, or why
 * it was refused. A refused file changes nothing: the medium already in the
 * drive or the deck stays there, and so does its copy saved in the browser.
 */
export type Opened<T> = { medium: T } | { refused: string };

/** Reads a file and parses it, catching anything that goes wrong on the way. */
export async function openMedium<T>(file: Blob, parse: (bytes: Uint8Array) => T): Promise<Opened<T>> {
  try {
    return { medium: parse(new Uint8Array(await file.arrayBuffer())) };
  } catch (error) {
    return { refused: error instanceof Error ? error.message : String(error) };
  }
}
