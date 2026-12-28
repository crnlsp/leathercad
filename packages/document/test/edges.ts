import type { Mm } from '@leathercad/core';
import type { FeatureId, FromEdge, HardwareHole } from '@leathercad/domain';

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
