import type { Mm } from '@leathercad/core';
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
 * still 100 × 50, not the 112 × 93 it takes up. Once it is a drawn path — kept
 * when its original went, or converted — it is still read along its sides, as
 * long as they are square, the way nearest to how it lies (`squareTurnOf`).
 * Any other outline has no sides to read along, and is read as it lies.
 *
 * A mirrored outline is read as the one it mirrors is, so the two of a pair
 * are one size however either is turned (`ResolvedPart.outlineTurnedRad`).
 *
 * Null with no outline to cut: none drawn, one that failed, or one hidden,
 * which is neither shown nor printed.
 */
export function pieceSize(part: ResolvedPart): PieceSize | null {
  const outline = part.features.find(
    ({ feature }) => feature.kind === 'cut-contour' && feature.role === 'outer',
  );
  if (outline?.ok !== true || !outline.feature.visible || !outline.path.closed) return null;
  const { path } = outline;
  const turnedRad = part.outlineTurnedRad;
  const box = PathOps.bbox(
    turnedRad === undefined ? path : PathOps.transform(path, MatOps.fromRotation(-turnedRad)),
  );
  return box === null ? null : { widthMm: RectOps.width(box), heightMm: RectOps.height(box) };
}
