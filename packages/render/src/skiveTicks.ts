import { skiveHatch, type ResolvedFeature } from '@leathercad/domain';
import type { Path } from '@leathercad/geometry';

import { SKIVE_HATCH } from './theme/index.js';

/**
 * A skive band's hatching as it is drawn, on the board and on paper alike
 * (9.21): ticks from its inner edge to the edge it runs along, in the theme's
 * step. Nothing for any other feature.
 */
export function skiveTicks(entry: Extract<ResolvedFeature, { ok: true }>): readonly Path[] {
  return entry.edge === undefined ? [] : skiveHatch(entry.edge, entry.path, SKIVE_HATCH.stepMm);
}
