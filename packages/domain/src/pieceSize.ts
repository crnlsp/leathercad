import { EPS_ANGLE, approxZero, type Mm, type Radians } from '@leathercad/core';
import { MatOps, PathOps, RectOps } from '@leathercad/geometry';

import type { ResolvedPart } from './evaluate.js';

/** How wide and how high a piece is, cut out. */
export interface PieceSize {
  readonly widthMm: Mm;
  readonly heightMm: Mm;
}

/**
 * The size a piece is cut at: the box its outline fills, arcs and curves to
 * where they reach, so a seam allowance and a rounded corner count as the
 * leather they are — what *Add overall size* reads (Q15).
 *
 * Across the piece rather than across the sheet: an outline drawn as a
 * rectangle, or grown from one, is read along that rectangle's own sides, as
 * its width and height are in Properties. A 100 × 50 panel turned 30° is
 * still 100 × 50, not the 112 × 93 it takes up. Any other outline has no sides
 * to read along, and is read as it lies.
 *
 * Null with no outline to cut: none drawn, one that failed, or one hidden,
 * which is neither shown nor printed.
 */
export function pieceSize(part: ResolvedPart): PieceSize | null {
  const outline = part.features.find(
    ({ feature }) => feature.kind === 'cut-contour' && feature.role === 'outer',
  );
  if (outline?.ok !== true || !outline.feature.visible || !outline.path.closed) return null;
  const turned = turnOf(part, outline.feature.id);
  const box = PathOps.bbox(
    approxZero(turned, EPS_ANGLE)
      ? outline.path
      : PathOps.transform(outline.path, MatOps.fromRotation(-turned)),
  );
  return box === null ? null : { widthMm: RectOps.width(box), heightMm: RectOps.height(box) };
}

/** How far the rectangle an outline is, or was grown from in this part, is turned. */
function turnOf(part: ResolvedPart, id: string): Radians {
  const seen = new Set<string>();
  for (let at: string | null = id; at !== null && !seen.has(at);) {
    seen.add(at);
    const wanted: string = at;
    const source = part.features.find(({ feature }) => feature.id === wanted)?.feature.source;
    if (source?.kind === 'shape') return source.shape.type === 'rect' ? source.shape.rotation : 0;
    at = source?.kind === 'derived' && source.op.type === 'offset' ? source.sourceId : null;
  }
  return 0;
}
