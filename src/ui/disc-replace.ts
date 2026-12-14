/**
 * Whether to ask before the discs in a drive are replaced or ejected: they
 * then leave the page and their copy in the browser is deleted, so what the
 * CPC wrote to them is lost unless the disc was downloaded since.
 */
import { t } from '../i18n/i18n';
import type { Disc } from './disc-set';

/** Remembers which discs were downloaded since the CPC last wrote to them. */
export class DownloadedDiscs {
  private readonly discs = new WeakSet<Disc>();

  /** The disc was just downloaded: its changes are safe in the file. */
  downloaded(disc: Disc): void {
    this.discs.add(disc);
  }

  /** The CPC wrote to the disc: the file downloaded before misses that. */
  written(disc: Disc): void {
    this.discs.delete(disc);
  }

  has(disc: Disc): boolean {
    return this.discs.has(disc);
  }
}

/** The discs that would lose changes: written to and not downloaded since (a set's other discs too). */
export function discsAtRisk(discs: readonly Disc[], downloaded: Pick<DownloadedDiscs, 'has'>): Disc[] {
  return discs.filter((disc) => disc.modified && !downloaded.has(disc));
}

/** The question to ask before the drive's discs leave it, or undefined when nothing would be lost. */
export function replaceQuestion(
  discs: readonly Disc[],
  downloaded: Pick<DownloadedDiscs, 'has'>,
  drive: string,
): string | undefined {
  const atRisk = discsAtRisk(discs, downloaded);
  if (atRisk.length === 0) return undefined;
  return t('drive.replaceModified', { drive, name: atRisk.map((disc) => disc.name).join(', ') });
}
