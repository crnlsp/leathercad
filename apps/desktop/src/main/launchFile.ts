import { extname, isAbsolute, resolve, sep, type PlatformPath } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The path rules an argument is read by: the running platform's, or either in a test. */
type PathRules = Pick<PlatformPath, 'extname' | 'isAbsolute' | 'resolve' | 'sep'>;

/**
 * The projects a launch was asked to open, from its command line (slice 8.5).
 *
 * Double-clicking a `.lcp` starts the app with the file's path as an
 * argument, on Linux and Windows alike. Everything else on the line is
 * Electron's or Chromium's — `.`, the app's own directory in development, and
 * switches — so only an argument naming a project counts: a path ending in
 * `.lcp`, resolved against the directory the launch came from. Several files
 * selected and opened together are one launch naming them all, and each gets
 * a tab, in the line's order.
 *
 * On Linux an argument may be the file's `file://` address instead: the
 * desktop entry's `%U` is a list of URLs, and a launcher may give either.
 *
 * A second launch while the app runs (8.11) is read the same way: the running
 * app is given that launch's whole command line and its directory.
 *
 * Only a **name** is checked here. Whether the file exists, and whether it is
 * a project, is found out by opening it, which says so in the app.
 *
 * `path` is the running platform's rules. Tests pass `posix` and `win32`, so
 * both are checked on every platform rather than each only on its own.
 */
export function projectPathsFromArgs(
  args: readonly string[],
  cwd: string,
  path: PathRules = { extname, isAbsolute, resolve, sep },
): string[] {
  return args
    .filter((arg) => !arg.startsWith('-') && path.extname(arg).toLowerCase() === '.lcp')
    .map((arg) => absolute(arg, cwd, path));
}

/**
 * The files of another kind on a launch's line — *Open with* on a drawing —
 * for the window to say they were not opened (Q55).
 *
 * Only what is certainly the maker's: a file that is there, after the program
 * and, in development, after the app's own folder (`appFolder`; null when
 * packaged), where Electron's arguments and a test's end. A switch is never
 * one, nor a word that names nothing on disk.
 */
export function otherFilesFromArgs(
  line: readonly string[],
  cwd: string,
  known: {
    readonly appFolder: string | null;
    readonly isFile: (path: string) => boolean;
  },
  path: PathRules = { extname, isAbsolute, resolve, sep },
): string[] {
  const start =
    known.appFolder === null
      ? 0
      : line.findIndex(
          (arg, i) => i > 0 && !arg.startsWith('-') && absolute(arg, cwd, path) === known.appFolder,
        );
  if (start === -1) return [];
  return line
    .slice(start + 1)
    .filter((arg) => !arg.startsWith('-') && path.extname(arg).toLowerCase() !== '.lcp')
    .map((arg) => absolute(arg, cwd, path))
    .filter(known.isFile);
}

/** The path an argument names, from the directory the launch came from. */
function absolute(arg: string, cwd: string, path: PathRules): string {
  const file = localPath(arg, path);
  return path.isAbsolute(file) ? path.resolve(file) : path.resolve(cwd, file);
}

/**
 * The file a `file://` address names, or the argument as it is: a path, or an
 * address of no file here — another machine's — which opening it reports.
 */
function localPath(arg: string, path: PathRules): string {
  if (!/^file:/i.test(arg)) return arg;
  try {
    return fileURLToPath(arg, { windows: path.sep === '\\' });
  } catch {
    return arg;
  }
}
