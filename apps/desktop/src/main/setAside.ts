import { access, rename, stat } from 'node:fs/promises';

/**
 * Moves a file out of the way of the app, beside where it was, as `.corrupt`:
 * a copy of unsaved work that does not load, or a damaged file of the app's
 * own (`ownFile.ts`). No store reads or removes that name, and one set aside
 * before is not written over. Gives back where the file is now — where it was,
 * when it could not be moved.
 *
 * **Nothing is deleted or written over on the strength of a failed read.** A
 * file the disk would not give up — locked for a moment, too many files open —
 * says nothing of what is in it. So only `ENOENT` means that there is none; a
 * copy is set aside only once it was read and is damaged, and otherwise left
 * as it is for the next start; copies are let go only by a list of tabs that
 * was read; and a file of the app's own is not written, nor moved, until it
 * can be read, and is set aside before it is written when it is damaged.
 */
export async function setAside(path: string): Promise<string> {
  try {
    let aside = `${path}.corrupt`;
    for (let n = 2; await isThere(aside); n++) aside = `${path}.corrupt-${String(n)}`;
    await rename(path, aside);
    return aside;
  } catch {
    return path;
  }
}

/** Whether an error says there is no such file, rather than that it could not be reached. */
export function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT';
}

/** Whether a project is no longer there, rather than out of reach for now. */
export function isGone(path: string): Promise<boolean> {
  return stat(path).then(() => false, isMissing);
}

/** Whether a file is there. Rejects when that cannot be told: it is not a no. */
export async function isThere(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}
