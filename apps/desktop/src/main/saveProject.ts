import { stat } from 'node:fs/promises';

import type { ProjectSave } from '@leathercad/platform';

import { writeFileAtomic } from './atomicWrite.js';
import type { ProjectWatch } from './projectWatch.js';
import { isMissing } from './setAside.js';

/**
 * Saves a project over its file, unless another program has written that file
 * since the app last read or wrote it (QA3): then nothing is written and the
 * maker is asked, for the other version may be the one to keep. `over` is
 * their answer, or a file they have just chosen in a dialog that asked.
 *
 * Asked of the file itself, not of what the watch has heard: a watch hears
 * late, and nothing at all from some network drives. When the disk will not
 * tell, nothing is written either: the save fails with its reason, and the
 * project stays unsaved.
 */
export async function saveProjectFile(
  watch: ProjectWatch,
  path: string,
  data: Uint8Array,
  over: boolean,
): Promise<ProjectSave> {
  if (!over && (await watch.changedSince(path))) return 'changed';
  await refuseReadOnly(path);
  await writeFileAtomic(path, data);
  // The app's own write is not a change made outside it (8.12).
  await watch.saw(path);
  return 'saved';
}

/**
 * A file marked read-only was locked by the maker, or by whoever sent it. The
 * atomic write replaces the file rather than writing into it, which its folder
 * alone allows, so the mark has to be asked about.
 */
async function refuseReadOnly(path: string): Promise<void> {
  const mode = await stat(path).then(
    (found) => found.mode,
    (error: unknown) => {
      if (isMissing(error)) return null;
      throw error;
    },
  );
  if (mode !== null && (mode & 0o222) === 0) {
    throw Object.assign(new Error('EACCES: the file is read-only'), { code: 'EACCES' });
  }
}
