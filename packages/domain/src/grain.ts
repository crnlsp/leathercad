import type { Mm } from '@leathercad/core';
import { PathOps, intersectPaths, polyline, type Vec2 } from '@leathercad/geometry';

import type { ResolvedPart } from './evaluate.js';
import type { PartId } from './feature.js';
import { distanceToEdge, isOnMaterial, materialOf, type Material } from './material.js';

/**
 * Where a piece's grain arrow goes (9.22, E5): a fact, derived on every
 * evaluation and never stored. How long the arrow is drawn, and its heads, are
 * the theme's (`render`), in true millimetres.
 */
export interface GrainMark {
  readonly partId: PartId;
  /** On the leather: the outline's centre of area, unless that is off it. */
  readonly point: Vec2;
  /** A unit vector along the grain. Either way: a grain has no head. */
  readonly direction: Vec2;
  /** How far the point is from the nearest edge, outline or cut-out: the room an arrow has. */
  readonly roomMm: Mm;
}

/**
 * The grain arrow of a piece whose grain is said, or null: not said, or no
 * outline to put it in.
 *
 * `grainDeg` is in the piece's own frame, which is the board's — so whatever
 * turns the piece turns the arrow, on paper too, where the paths it is drawn
 * as turn with the rest of the piece.
 */
export function grainMark(part: ResolvedPart): GrainMark | null {
  const { grainDeg } = part.part;
  if (grainDeg === undefined) return null;
  const material = materialOf(part);
  if (material.outer === null) return null;
  const centre = PathOps.centreOfArea(material.outer);
  if (centre === null) return null;
  const point = isOnMaterial(material, centre) ? centre : widestSpanMiddle(material, centre.y);
  if (point === null) return null;
  const radians = (grainDeg * Math.PI) / 180;
  return {
    partId: part.part.id,
    point,
    direction: { x: Math.cos(radians), y: Math.sin(radians) },
    roomMm: distanceToEdge(material, point),
  };
}

/**
 * The middle of the widest stretch of leather across the piece at height `y`.
 *
 * ponytail: one horizontal cut through the centre's height, not a pole of
 * inaccessibility. It lands on the leather whenever leather crosses that
 * height, which the centre of area guarantees for the outline; a cut-out
 * spanning the whole width there would leave none, and then nothing is marked.
 * A true pole is the way out if a piece ever needs it.
 */
function widestSpanMiddle(material: Material, y: number): Vec2 | null {
  const box = PathOps.bbox(material.outer!)!;
  const across = polyline(
    [
      { x: box.minX - 1, y },
      { x: box.maxX + 1, y },
    ],
    false,
  );
  const xs = [material.outer!, ...material.holes]
    .flatMap((edge) => intersectPaths(across, edge).map((hit) => hit.point.x))
    .sort((a, b) => a - b);

  let best: Vec2 | null = null;
  let widest = 0;
  for (let i = 0; i + 1 < xs.length; i++) {
    const width = xs[i + 1]! - xs[i]!;
    const middle = { x: (xs[i]! + xs[i + 1]!) / 2, y };
    if (width > widest && isOnMaterial(material, middle)) {
      widest = width;
      best = middle;
    }
  }
  return best;
}
