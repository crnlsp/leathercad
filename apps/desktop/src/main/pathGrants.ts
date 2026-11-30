import { realpathSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path';

import { REFUSAL } from '../shared/refusals.js';

/** What the renderer asks to do with a path. */
export type PathUse = 'read' | 'write' | 'view';

/**
 * The files the external viewer may be asked to open. `shell.openPath` runs
 * whatever the operating system registered for a file, so a path that could
 * name a program — `.sh`, `.exe`, `.desktop` — must never reach it. The app
 * only ever opens the PDF it has just exported.
 */
const VIEWABLE = new Set(['.pdf']);

/**
 * The paths the renderer may read, write, or hand to the viewer: those the
 * user chose in the app's own open and save dialogs during this session.
 *
 * The renderer is sandboxed, but it passes paths to the main process, which
 * is not. Without this, anything that ran in the renderer could read or
 * overwrite any file the user can. A dialog is the user saying which file;
 * the grant lasts until the app quits and is never written anywhere.
 */
export class PathGrants {
  private readonly granted = new Set<string>();

  /**
   * Records a path a dialog returned, and returns it as granted — the file's
   * real path (`realPath`), which is the one to hand the renderer — or null
   * for a relative path, never granted. `extensions` are the dialog's filter
   * extensions: Save and Export append one when the name typed has none, so
   * that name is granted too.
   */
  grant(path: string, extensions: readonly string[] = []): string | null {
    if (!isAbsolute(path)) return null;
    const chosen = realPath(resolve(path));
    this.granted.add(chosen);
    for (const extension of extensions) {
      // The filters come from the renderer too: an extension is letters and
      // digits, never a separator or a `..` that would name another file.
      const bare = extension.replace(/^\./, '');
      if (/^[a-z0-9]+$/i.test(bare)) this.granted.add(`${chosen}.${bare}`);
    }
    return chosen;
  }

  /** Whether the renderer may use `path` this way. Anything but a string is refused. */
  allows(path: unknown, use: PathUse): boolean {
    if (typeof path !== 'string' || !isAbsolute(path)) return false;
    const target = resolve(path);
    if (!this.granted.has(target)) return false;
    return use !== 'view' || VIEWABLE.has(extname(target).toLowerCase());
  }

  /** As `allows`, but throws the refusal the renderer words. */
  check(path: unknown, use: PathUse): string {
    if (!this.allows(path, use)) {
      throw new Error(use === 'view' ? REFUSAL.notViewable : REFUSAL.notGranted);
    }
    return path as string;
  }
}

/**
 * A file's one path (R17): links followed, and the case the disk keeps where
 * it ignores case. The window finds an open project's tab by its path, so a
 * project reached through a linked folder — or, on macOS, anywhere under /var,
 * which Finder names by /private/var — would otherwise open twice, two tabs
 * to save over one file. A name not on disk yet, as Save gives, is its real
 * folder and its name; with no folder either, the path as given.
 */
function realPath(path: string): string {
  const real = realOrNull(path);
  if (real !== null) return real;
  const folder = realOrNull(dirname(path));
  return folder === null ? path : join(folder, basename(path));
}

/** The real path, or null where there is nothing on disk to follow. */
function realOrNull(path: string): string | null {
  try {
    return realpathSync.native(path);
  } catch {
    return null;
  }
}
