import { cleanName } from '@leathercad/core';

/**
 * File names by Windows' rules everywhere, where the strictest are, so a file
 * named on Linux can still be copied to a Windows machine.
 */

/** Characters no file name may hold. */
export const FORBIDDEN = /[<>:"/\\|?*]/;
/** Names Windows keeps for devices, with or without an extension. */
export const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
/** Long enough for any name a maker types; short of every file system's limit. */
export const MAX_LENGTH = 200;

/**
 * The file name a save dialog suggests for a project: its own words, with a
 * dash for what no file name may hold — "Wallet 1/2" is `Wallet 1-2.pdf`, not
 * `2.pdf` in a folder called "Wallet 1" — and `_` before a name Windows keeps.
 * The project's name is untouched. `unnamed` where there are no words.
 */
export function suggestedFileName(name: string, extension: string, unnamed: string): string {
  const words = cleanName(name).trim().replace(new RegExp(FORBIDDEN.source, 'g'), '-');
  const kept = [...(words === '' ? unnamed : words)].slice(0, MAX_LENGTH).join('');
  return `${RESERVED.test(kept) ? '_' : ''}${kept}.${extension}`;
}

/** Where the name at the end of a path starts. */
function nameStart(path: string): number {
  // A path from a dialog is absolute: with a slash first, where a backslash is
  // a letter like any other, or Windows'.
  return path.startsWith('/')
    ? path.lastIndexOf('/') + 1
    : Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/')) + 1;
}

/** The last part of a path, on any platform. */
export function fileName(path: string): string {
  return path.slice(nameStart(path));
}

/** Whether a file's name is a project's. */
export function namesProject(path: string): boolean {
  return /[^/\\]\.lcp$/i.test(path);
}

/** The folders of a path, and the name at its end. */
export function pathParts(path: string): string[] {
  return path.split(path.startsWith('/') ? '/' : /[\\/]/);
}

/**
 * `name` in the folder `path` is in: where a dialog about an open project
 * starts. The name alone, and so wherever the system last was, for a project
 * with no file.
 */
export function besideFile(path: string | null, name: string): string {
  return path === null ? name : `${path.slice(0, nameStart(path))}${name}`;
}
