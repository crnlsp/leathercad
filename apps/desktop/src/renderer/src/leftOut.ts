import { InvalidProjectFileError } from '@leathercad/persist';
import type { CopyFate } from '@leathercad/platform';

import type { Translate } from '../../shared/i18n.js';
import { codeOf, readErrorText } from './fileErrorText.js';
import { refusalOf } from './platformBridge.js';
import { projectNameOf } from './projectTabs.js';

/** Unsaved work that the maker might expect to be open and is not. */
export interface LeftOut {
  /** Kept as the window closed, or left by a crash. */
  readonly of: 'kept' | 'crash';
  /**
   * The project it was work on, and whether that is open, as last saved: its
   * own file may have been refused too. Null for none, or not known.
   */
  readonly project: { readonly path: string; readonly open: boolean } | null;
  /** What became of its copy; null when copies could not be looked for at all. */
  readonly fate: CopyFate | null;
  readonly error: unknown;
}

/**
 * What to do with a copy of unsaved work that did not open. Only one that is
 * damaged is set aside: a newer version's, one there is no room for, or one
 * that failed in a way nothing expected, may open at a later start.
 */
export async function putBy(
  error: unknown,
  copy: { readonly aside: () => Promise<string>; readonly leave: () => Promise<void> },
): Promise<CopyFate> {
  if (error instanceof InvalidProjectFileError) return { at: await copy.aside() };
  await copy.leave();
  return 'next-start';
}

/** One thing to tell: what was not opened and why, and where a copy of it is set aside. */
export interface LeftOutWords {
  readonly said: readonly string[];
  readonly at: string | null;
}

export function leftOutWords(left: LeftOut, t: Translate): LeftOutWords {
  const { fate } = left;
  const aside = typeof fate === 'object' && fate !== null;
  // Set aside by a start that ended before it was said: why is no longer known.
  const known = !(aside && codeOf(refusalOf(left.error)) === 'ENOENT');
  return {
    said: [
      what(left, t),
      ...(known ? [readErrorText(left.error, t)] : []),
      ...(fate === 'gone' ? [] : [t(aside ? 'leftOut.setAside' : 'leftOut.nextStart')]),
    ],
    at: aside ? fate.at : null,
  };
}

function what({ of, project, fate }: LeftOut, t: Translate): string {
  if (fate === null) return t(of === 'kept' ? 'leftOut.keptUnlisted' : 'leftOut.crashUnlisted');
  if (of === 'crash') return t('leftOut.crash');
  if (project === null) return t('file.keptUnreadable');
  const name = projectNameOf(project.path);
  return t(project.open ? 'file.keptUnreadableOf' : 'file.keptUnreadableShut', { name });
}
