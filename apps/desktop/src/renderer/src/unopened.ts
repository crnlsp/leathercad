import { fileName, namesProject, pathParts } from '../../shared/fileNames.js';
import type { Translate } from '../../shared/i18n.js';
import { DROP_LIMIT, REFUSAL } from '../../shared/refusals.js';
import { codeOf, fileErrorText, readErrorText } from './fileErrorText.js';
import { refusalOf } from './platformBridge.js';

/**
 * A file the maker asked for that was not opened, and why (Q55). Told in a
 * dialog of its own, and not in the tab in front, which has nothing to do with
 * it: the next file to open would come to the front with nothing said.
 */
export interface Unopened {
  readonly path: string;
  readonly error: unknown;
}

/** Files not opened for one reason: their names, how many more there are, and the reason. */
export interface UnopenedWords {
  readonly names: readonly string[];
  readonly more: number;
  readonly said: string;
}

/**
 * How many names stand in the notice as they are: a longer list scrolls in a
 * box of its own. Of files that are no projects — a folder of photographs —
 * no more than these are named, and the rest are counted.
 */
export const NAMES_SHOWN = 10;

/**
 * The files of a drop, by their paths. One that is on no disk has a name alone:
 * a project out of a message or an archive is told of, and a picture dragged
 * out of a page, this one's own included, is no file of the maker's.
 */
export function droppedPaths<F extends { readonly name: string }>(
  files: readonly F[],
  pathOf: (file: F) => string,
): string[] {
  return files.flatMap((file) => {
    const path = pathOf(file);
    if (path !== '') return [path];
    return namesProject(file.name) ? [file.name] : [];
  });
}

/** Those told already with `next`: a file asked for again is told once, as it went last. */
export function withUnopened(
  told: readonly Unopened[],
  next: readonly Unopened[],
): readonly Unopened[] {
  const again = new Set(next.map(({ path }) => path));
  return [...told.filter(({ path }) => !again.has(path)), ...next];
}

/** The files in words, one group for each reason, in the order each was first met. */
export function unopenedWords(files: readonly Unopened[], t: Translate): readonly UnopenedWords[] {
  const groups = new Map<string, Unopened[]>();
  for (const file of files) {
    const why = fileErrorText(file.error, t);
    groups.set(why, [...(groups.get(why) ?? []), file]);
  }
  const named = new Map<string, string[]>();
  for (const { path } of files) {
    const name = fileName(path);
    named.set(name, [...(named.get(name) ?? []), path]);
  }
  return [...groups.values()].map((group) => {
    const count = group.length;
    const counted = codeOf(refusalOf(group[0]!.error)) === REFUSAL.otherKind;
    // Not “and 1 more”, where the name itself takes no more room.
    const shown = counted && count > NAMES_SHOWN + 1 ? NAMES_SHOWN : count;
    return {
      names: group.slice(0, shown).map(({ path }) => apart(path, named.get(fileName(path)) ?? [])),
      more: count - shown,
      said: reason(group[0]!.error, count, t),
    };
  });
}

/** Why `count` files were not opened, for a sentence under their names. */
function reason(error: unknown, count: number, t: Translate): string {
  switch (codeOf(refusalOf(error))) {
    case REFUSAL.otherKind:
      return t('unopened.otherKind', { count });
    case REFUSAL.noPlace:
      return t('unopened.noPlace', { count });
    case REFUSAL.tooManyDropped:
      return t('unopened.tooMany', { count, limit: DROP_LIMIT });
    default: {
      const said = readErrorText(error, t);
      return count === 1 ? said : t('unopened.each', { reason: said });
    }
  }
}

/**
 * A file's name, with as many of its folders as tell it from the others of
 * that name and no more of its path: `Belts/Pattern.lcp`.
 */
function apart(path: string, ofThatName: readonly string[]): string {
  const parts = pathParts(path);
  const others = ofThatName.filter((other) => other !== path).map(pathParts);
  let from = parts.length - 1;
  const end = (of: readonly string[]): string => of.slice(from - parts.length).join('/');
  while (from > 0 && others.some((other) => end(other) === end(parts))) from -= 1;
  return end(parts);
}
