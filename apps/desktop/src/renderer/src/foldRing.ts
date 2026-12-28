import type { Mm } from '@leathercad/core';
import {
  creasesBeside,
  evaluate,
  foldOriginals,
  leatherAlongFold,
  materialOf,
  type FeatureId,
  type FoldHardware,
  type Project,
} from '@leathercad/domain';

/** What is said so far of the ring or buckle a fold goes round (9.39). */
export interface SaidOfRing {
  readonly said: Partial<FoldHardware>;
  /** The whole of it, once there is one: what the fold can keep. */
  readonly whole: FoldHardware | null;
}

/**
 * What a fold says, or what is typed so far, with one more thing said. A name
 * and two sizes are one fact, so until there are all three it waits where it is
 * typed rather than going into the document with a size nobody measured.
 */
export function sayingOfRing(
  before: Partial<FoldHardware>,
  change: Partial<FoldHardware>,
): SaidOfRing {
  const said = { ...before, ...change };
  const { name, insideMm, thicknessMm } = said;
  const whole =
    name === undefined || insideMm === undefined || thicknessMm === undefined
      ? null
      : { ...said, name, insideMm, thicknessMm };
  return { said, whole };
}

/** How wide the leather is along a fold, or null where that cannot be read (`leatherAlongFold`). */
export function leatherWidthAt(project: Project, foldId: FeatureId): Mm | null {
  for (const part of evaluate(project).parts) {
    const entry = part.features.find((each) => each.feature.id === foldId);
    if (entry?.ok !== true || entry.feature.kind !== 'fold-line') continue;
    const creases = creasesBeside(entry.feature, part.features, foldOriginals(project));
    return leatherAlongFold(materialOf(part), entry.path, creases)?.widthMm ?? null;
  }
  return null;
}
