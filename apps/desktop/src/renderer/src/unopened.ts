import { fileName } from '../../shared/fileNames.js';
import type { Translate } from '../../shared/i18n.js';
import { DROP_LIMIT, REFUSAL } from '../../shared/refusals.js';
import { codeOf, fileErrorText } from './fileErrorText.js';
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

/** How many names of one reason are shown, so that a long list stays a notice. */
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
    return file.name.toLowerCase().endsWith('.lcp') ? [file.name] : [];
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
  const names = files.map(({ path }) => fileName(path));
  const shared = new Set(names.filter((name, i) => names.indexOf(name) !== i));
  return [...groups.values()].map((group) => {
    const count = group.length;
    // Not “and 1 more”, where the name itself takes no more room.
    const shown = count <= NAMES_SHOWN + 1 ? count : NAMES_SHOWN;
    return {
      names: group.slice(0, shown).map(({ path }) => {
        const name = fileName(path);
        return shared.has(name) ? inFolder(path, name) : name;
      }),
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
      const said = fileErrorText(error, t);
      return count === 1 ? said : t('unopened.each', { reason: said });
    }
  }
}

/** `Belts/Pattern.lcp`: enough to tell two files of one name apart, and no more of the path. */
function inFolder(path: string, name: string): string {
  const folder = path.slice(0, -name.length - 1);
  return folder === '' ? name : `${fileName(folder)}/${name}`;
}
