import { ResourceLimitError } from '@leathercad/core';
import type { Project } from '@leathercad/domain';
import { loadProject, type MigrationNote } from '@leathercad/persist';
import type { PlatformHost } from '@leathercad/platform';

import { putBy, type LeftOut } from './leftOut.js';

/** A copy a crashed session left, loaded and ready to offer. */
export interface RecoveryOffer {
  readonly id: string;
  readonly savedAt: string;
  /** Null for work this build has no room for: valid, so neither recovered nor set aside. */
  readonly project: Project | null;
  /** What opening it had to choose, told once it is recovered (9.1a). */
  readonly notes: readonly MigrationNote[];
}

export interface RecoverySearch {
  readonly offer: RecoveryOffer | null;
  /** Why the offer cannot be recovered; null when it can. */
  readonly error: ResourceLimitError | null;
  /** The copies that could not be read, and what became of each, for the maker to be told. */
  readonly left: readonly LeftOut[];
}

/**
 * The next copy a crash left that loads. One that does not is set aside if it is
 * damaged and left for the next start if not, never fatal, and the next is
 * tried. Never rejects: a start that
 * could not look says so, and goes on.
 */
export async function findRecovery(
  host: Pick<PlatformHost, 'findRecovery' | 'resolveRecovery' | 'setRecoveryAside'>,
): Promise<RecoverySearch> {
  const left: LeftOut[] = [];
  try {
    // Each is offered, set aside or left, and the main process finds none twice.
    for (;;) {
      const found = await host.findRecovery();
      if (found === null) return { offer: null, error: null, left };
      const { id, savedAt, data } = found;
      let refused: unknown = new Error(found.refusal ?? '');
      if (data !== null) {
        try {
          const { project, notes } = loadProject(data);
          return { offer: { id, savedAt, project, notes }, error: null, left };
        } catch (error) {
          if (error instanceof ResourceLimitError) {
            return { offer: { id, savedAt, project: null, notes: [] }, error, left };
          }
          refused = error;
        }
      }
      const fate = await putBy(refused, {
        aside: () => host.setRecoveryAside(id),
        leave: () => host.resolveRecovery(id, 'keep'),
      });
      left.push({ of: 'crash', project: null, fate, error: refused });
    }
  } catch (error) {
    left.push({ of: 'crash', project: null, fate: null, error });
    return { offer: null, error: null, left };
  }
}
