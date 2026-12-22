import type { Project } from '@leathercad/domain';
import type { MigrationNote } from '@leathercad/persist';

import type { I18n } from '../../shared/i18n.js';
import { thickness } from '../../shared/lengths.js';

/**
 * What opening an older project had to choose for the maker, in their words
 * (9.1a): one sentence a piece whose folds said different thicknesses.
 */
export function openedText(
  project: Project,
  notes: readonly MigrationNote[],
  { t, list, length }: I18n,
): string[] {
  return notes.map((note) =>
    t('file.thicknessKept', {
      piece: note.partName,
      project: project.name || t('app.untitled'),
      said: list(note.saidMm.map((mm) => length(thickness(mm)))),
      kept: thickness(note.keptMm),
    }),
  );
}
