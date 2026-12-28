import { evaluate, type FeatureId, type Project } from '@leathercad/domain';
import { subPath } from '@leathercad/geometry';

import { pathItem, type DisplayList } from './displayList.js';
import { CANVAS } from './theme/index.js';

/** One edge of an outline or a cut-out: from this corner to the next one. */
export interface EdgeOf {
  readonly featureId: FeatureId;
  readonly edge: number;
}

/**
 * Screen-only feedback while an edge is being chosen (9.24b): the edge, lit as
 * what is selected is, from the middle of one corner to the middle of the next.
 */
export function edgeLight(project: Project, { featureId, edge }: EdgeOf): DisplayList {
  const entry = evaluate(project)
    .parts.flatMap((p) => p.features)
    .find((f) => f.feature.id === featureId);
  if (entry?.ok !== true) return { items: [] };
  const from = entry.anchors[edge] ?? null;
  const to = entry.anchors[(edge + 1) % entry.anchors.length] ?? null;
  if (from === null || to === null) return { items: [] };
  const { selected: colour, widthPx } = CANVAS.halo;
  return {
    items: [
      pathItem('construction', subPath(entry.path, from, to), { colour, widthPx, dashMm: [] }),
    ],
  };
}
