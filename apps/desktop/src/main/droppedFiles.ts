import { stat } from 'node:fs/promises';
import { extname, isAbsolute } from 'node:path';

import type { DroppedFiles, UnopenedFile } from '@leathercad/platform';

import { DROP_LIMIT, REFUSAL } from '../shared/refusals.js';
import { realPath, type PathGrants } from './pathGrants.js';
import { isProjectPath } from './preferences.js';

/**
 * The files of one drop on the window (8.12), as the renderer names them: each
 * granted, once, or left with why, for the maker to be told (Q55).
 *
 * A drop is the maker choosing a file, as a dialog is, but the main process
 * cannot see it happen: it takes the renderer's word for the path. So only a
 * `.lcp` that is there is granted — never another kind of file, nor one that a
 * link named `.lcp` leads to. SECURITY.md says so. No more than `DROP_LIMIT` that are not open yet are, so that the
 * same drop again opens the rest.
 */
export async function takeDropped(
  paths: unknown,
  grants: PathGrants,
  isOpen: (path: string) => boolean,
): Promise<DroppedFiles> {
  const granted = new Set<string>();
  const left: UnopenedFile[] = [];
  let opening = 0;
  for (const path of Array.isArray(paths) ? (paths as unknown[]) : []) {
    if (typeof path !== 'string') continue;
    const refusal = await whyNot(path);
    if (refusal !== null) {
      left.push({ path, refusal });
      continue;
    }
    const real = realPath(path);
    if (!isProjectPath(real)) {
      left.push({ path: real, refusal: REFUSAL.otherKind });
      continue;
    }
    if (granted.has(real)) continue;
    if (!isOpen(real) && ++opening > DROP_LIMIT) {
      left.push({ path: real, refusal: REFUSAL.tooManyDropped });
      continue;
    }
    grants.grant(real);
    granted.add(real);
  }
  return { granted: [...granted], left };
}

/** Why a dropped file cannot be opened, as far as can be told without reading it; or null. */
async function whyNot(path: string): Promise<string | null> {
  if (extname(path).toLowerCase() !== '.lcp') return REFUSAL.otherKind;
  // A file that is on no disk — out of a browser, say — has a name and no path.
  if (!isAbsolute(path)) return REFUSAL.noPlace;
  return stat(path).then(
    () => null,
    (error: unknown) => (error as Error).message,
  );
}
