/** What a file opened or dropped on the page is, by its extension. */
export type FileKind = 'snapshot' | 'tape' | 'disc';

/** .sna is a snapshot, .cdt and .tzx a tape; anything else is tried as a .dsk disc. */
export function fileKind(name: string): FileKind {
  const lower = name.toLowerCase();
  if (lower.endsWith('.sna')) return 'snapshot';
  if (lower.endsWith('.cdt') || lower.endsWith('.tzx')) return 'tape';
  return 'disc';
}
