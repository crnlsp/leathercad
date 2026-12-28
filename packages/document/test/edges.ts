import type { Mm } from '@leathercad/core';
import type { FeatureId, FromEdge, HardwareHole, Project } from '@leathercad/domain';
import type { Vec2 } from '@leathercad/geometry';

import { featureIn, pathOf } from './reading.js';

/** Holes placed from an edge (9.24a), as a file holds one. */

/** So far along a side from its middle, the way the outline runs. */
export const middle = (offsetMm: Mm = 0): FromEdge['along'] => ({ from: 'middle', offsetMm });

/** So far in from the edge at one end of a side. */
export const fromSide = (side: 'before' | 'after', insetMm: Mm): FromEdge['along'] => ({
  from: 'side',
  side,
  insetMm,
});

/** A 4 mm hole's place: so far in from an edge, and in the middle of it unless said. */
export const place = (
  edge: number,
  insetMm: Mm,
  along: FromEdge['along'] = middle(),
): FromEdge => ({ type: 'from-edge', radiusMm: 2, edge, insetMm, along });

/** A snap placed from an edge of `sourceId`. */
export const snapAt = (id: FeatureId, sourceId: FeatureId, op: FromEdge): HardwareHole => ({
  id,
  name: 'Snap 4 mm',
  visible: true,
  locked: false,
  kind: 'hardware-hole',
  hardwareType: 'snap',
  source: { kind: 'derived', sourceId, op },
});

/** Where a hole is. */
export function centreOf(project: Project, id = 'snap'): Vec2 {
  const [arc] = pathOf(project, id).segments;
  if (arc?.kind !== 'arc') throw new Error(`${id} is not round`);
  return arc.centre;
}

/** What a hole placed from an edge is measured from, and how far it is. */
export function opOf(project: Project, id = 'snap'): FromEdge {
  const source = featureIn(project, id)?.source;
  if (source?.kind !== 'derived' || source.op.type !== 'from-edge') {
    throw new Error(`${id} is not placed from an edge`);
  }
  return source.op;
}
