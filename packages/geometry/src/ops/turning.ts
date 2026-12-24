import { approxLte, approxZero, EPS_LENGTH, type Mm } from '@leathercad/core';

import type { Path } from '../path/index.js';
import {
  length as segmentLength,
  tangentAt,
  type ArcSegment,
  type LineSegment,
} from '../segment/index.js';
import { cross, dot, type Vec2 } from '../vec2.js';

/**
 * How a path of straight edges and arcs turns as it is walked: left is
 * positive, right negative, in radians, and never wrapped — a run all the way
 * round a loop has turned by a whole turn.
 */
export interface Turning {
  /** How far it has turned by `s` along it. A corner at `s` is counted. */
  readonly by: (s: Mm) => number;
  readonly totalRad: number;
  /** Each corner between two edges that are not in one line, in order: how far it turns. */
  readonly corners: readonly number[];
  /** Each arc, in order: its radius, and which way it turns. */
  readonly bends: readonly { readonly radius: Mm; readonly left: boolean }[];
}

/**
 * Walks a path and reads how it turns (9.1c): what a strip set outside the path
 * is longer by, for each millimetre it is set out (docs/geometry.md §9b).
 *
 * Null for a path with a cubic in it, whose turning is not read. The corner a
 * closed path closes on is counted at its end.
 */
export function turning(p: Path): Turning | null {
  // A repeated point has no direction to turn from.
  const edges = p.segments.filter((s) => !approxZero(segmentLength(s), EPS_LENGTH));
  if (!edges.every((s): s is LineSegment | ArcSegment => s.kind !== 'cubic')) return null;

  const steps: { from: Mm; lengthMm: Mm; before: number; sweep: number }[] = [];
  const corners: number[] = [];
  const bends: { radius: Mm; left: boolean }[] = [];
  let along = 0;
  let turned = 0;
  const corner = (before: Vec2, after: Vec2): void => {
    const rad = Math.atan2(cross(before, after), dot(before, after));
    corners.push(rad);
    turned += rad;
  };
  for (const [i, edge] of edges.entries()) {
    if (i > 0) corner(tangentAt(edges[i - 1]!, 1), tangentAt(edge, 0));
    const lengthMm = segmentLength(edge);
    const sweep = edge.kind === 'arc' ? edge.sweepAngle : 0;
    steps.push({ from: along, lengthMm, before: turned, sweep });
    if (edge.kind === 'arc') bends.push({ radius: edge.radius, left: edge.sweepAngle > 0 });
    along += lengthMm;
    turned += sweep;
  }
  if (p.closed && edges.length > 0) corner(tangentAt(edges.at(-1)!, 1), tangentAt(edges[0]!, 0));

  return {
    totalRad: turned,
    corners,
    bends,
    by: (s) => {
      if (s > along) return turned;
      let at = steps[0];
      for (const step of steps) if (approxLte(step.from, s, EPS_LENGTH)) at = step;
      if (at === undefined) return 0;
      const t = Math.min(1, Math.max(0, (s - at.from) / at.lengthMm));
      return at.before + at.sweep * t;
    },
  };
}
