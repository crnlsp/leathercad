import {
  openingsOf,
  skiveHatch,
  type ResolvedFeature,
  type ResolvedPart,
} from '@leathercad/domain';
import type { Path } from '@leathercad/geometry';

import { SKIVE_HATCH } from './theme/index.js';

/**
 * A skive band's hatching as it is drawn, on the board and on paper alike
 * (9.21): ticks from its inner edge to the edge it runs along, in the theme's
 * step, broken where the part is cut away or punched. Nothing for any other
 * feature.
 */
export function skiveTicks(
  entry: Extract<ResolvedFeature, { ok: true }>,
  part: ResolvedPart,
): readonly Path[] {
  return entry.edge === undefined
    ? []
    : skiveHatch(entry.edge, entry.path, SKIVE_HATCH.stepMm, openingsOf(part));
}
