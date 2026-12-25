import type { RecentFile } from '@leathercad/platform';

/**
 * What was drawn for each listed project, kept while the window lives and
 * never written down (U.34): re-reading a full list is a third of a second of
 * empty pictures each time the start screen comes back.
 */
export type DrawingCache = Map<string, { modified: number; drawing: string | null }>;

export interface DrawingWork {
  /** A listed project's bytes, or null where they cannot be had. */
  readonly read: (path: string) => Promise<Uint8Array | null>;
  /** The picture of those bytes, or null. */
  readonly draw: (bytes: Uint8Array) => Promise<string | null>;
  readonly found: (path: string, drawing: string | null) => void;
  /** The start screen has gone, or the list has changed: stop. */
  readonly cancelled: () => boolean;
}

/**
 * Draws the recent projects one after another, so only one file is held at a
 * time: those with a date first, in the list's order, then the others. A file
 * with no date is gone or on a drive that does not answer, and waiting for it
 * must not hold up the rest. A file is read again only once it has been saved
 * since.
 */
export async function drawRecents(
  files: readonly RecentFile[],
  cache: DrawingCache,
  { read, draw, found, cancelled }: DrawingWork,
): Promise<void> {
  const listed = new Set(files.map((file) => file.path));
  for (const path of cache.keys()) if (!listed.has(path)) cache.delete(path);

  const dated = (file: RecentFile): number => (file.modified === null ? 1 : 0);
  // `sort` is stable, so each half keeps the list's order.
  for (const { path, modified } of [...files].sort((a, b) => dated(a) - dated(b))) {
    if (cancelled()) return;
    const kept = cache.get(path);
    if (kept !== undefined && kept.modified === modified) {
      found(path, kept.drawing);
      continue;
    }
    const bytes = await read(path).catch(() => null);
    const drawing = bytes === null ? null : await draw(bytes);
    // Gone while it was drawn: what came back may be no answer at all.
    if (cancelled()) return;
    if (bytes !== null && modified !== null) cache.set(path, { modified, drawing });
    found(path, drawing);
  }
}
