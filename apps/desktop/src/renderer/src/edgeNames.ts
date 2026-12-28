import { EPS_ANGLE, approxEq } from '@leathercad/core';
import type { CutContour, StraightEdge } from '@leathercad/domain';

import type { Translate } from '../../shared/i18n.js';
import type { OpenSide } from './offsetRun.js';

/** Edges by number, as they are called: the side of the piece each is. */
export type EdgeSides = ReadonlyMap<number, OpenSide>;

/**
 * The edges that are a side of the piece as the board shows it: square to the
 * board, and the only one that is that side. *Top* is either half of an edge a
 * thumb notch is cut into, and no edge of a piece at an angle, so those are
 * named by their corners.
 */
export function edgeSides(edges: readonly StraightEdge[], role: CutContour['role']): EdgeSides {
  const sides = new Map<number, OpenSide>();
  for (const { edge, into } of edges) {
    // Out of an outline is off the leather; out of a cut-out is into it.
    const out = role === 'outer' ? { x: -into.x, y: -into.y } : into;
    const side = sideFacing(out.x, out.y);
    if (side !== null) sides.set(edge, side);
  }
  const all = [...sides.values()];
  return new Map([...sides].filter(([, side]) => all.indexOf(side) === all.lastIndexOf(side)));
}

/** The board's side a direction faces, give or take thousandths of a degree a maker cannot see. */
function sideFacing(x: number, y: number): OpenSide | null {
  if (approxEq(x, 1, EPS_ANGLE)) return 'right';
  if (approxEq(x, -1, EPS_ANGLE)) return 'left';
  if (approxEq(y, 1, EPS_ANGLE)) return 'top';
  if (approxEq(y, -1, EPS_ANGLE)) return 'bottom';
  return null;
}

/** An edge in words: *Right*, or *Corners 2–3* as the board numbers them. */
export function edgeName(edge: number, corners: number, sides: EdgeSides, t: Translate): string {
  const side = sides.get(edge);
  return side === undefined
    ? t('edge.corners', { from: edge + 1, to: ((edge + 1) % corners) + 1 })
    : t(`edge.side.${side}`);
}
