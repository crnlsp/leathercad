import {
  EPS_ANGLE,
  EPS_LENGTH,
  approxZero,
  assertFinite,
  quantise,
  type Mm,
} from '@leathercad/core';
import {
  PathOps,
  SegmentOps,
  Vec2Ops,
  type LineSegment,
  type Path,
  type Segment,
  type Vec2,
} from '@leathercad/geometry';

import type { CutContour, Derivation } from './feature.js';

/**
 * A place measured from an edge of a cut contour (9.24a, D10).
 *
 * A **side** is what lies between two corners next to each other, and is
 * measured between the points its edges would meet at, not where its straight
 * part stops: 20 mm in from the edge beside it is 20 mm whatever radius the
 * corner between them has, and its middle stays its middle with a different
 * rounding at each end.
 *
 * Read off the contour as it **resolved**, never off its parameters: an outline
 * opened at a fold, fitted to a seam, mirrored or grown from its stitching
 * carries its corners under the same numbers (ADR 0010), and its edges are
 * where evaluation put them.
 */

export type FromEdge = Extract<Derivation, { type: 'from-edge' }>;

/** A cut contour as evaluation resolves it: what a place is measured on. */
export interface CutEdge {
  readonly path: Path;
  readonly anchors: readonly (Mm | null)[];
  /** Which side of the line the leather is on: inside an outline, outside a cut-out. */
  readonly role: CutContour['role'];
}

/** Why no place can be measured from a side. */
export type EdgePlacementRefusal =
  /** No such side: the contour has fewer corners, or one at an end of it is gone. */
  | 'missing'
  /** A curve, a bend, or two roundings with nothing straight between them. */
  | 'not-straight'
  /** Two straight edges do not meet where it is measured from. */
  | 'no-corner';

/**
 * Where the hole's centre is, or why there is no such place.
 *
 * @throws RangeError for a distance that is not finite.
 */
export function placeFromEdge(contour: CutEdge, op: FromEdge): Vec2 | EdgePlacementRefusal {
  const { along } = op;
  assertFinite(op.insetMm, 'inset');
  assertFinite(along.from === 'middle' ? along.offsetMm : along.insetMm, 'distance along the edge');
  const side = sideOf(walkOf(contour), op.edge);
  if (typeof side === 'string') return side;

  if (along.from === 'middle') {
    const middle = middleOf(side);
    if (middle === null) return 'no-corner';
    const foot = Vec2Ops.add(middle, Vec2Ops.scale(side.way, along.offsetMm));
    return Vec2Ops.add(foot, Vec2Ops.scale(side.into, op.insetMm));
  }

  const end = side[along.side];
  if (end === null || end.beside === null) return 'no-corner';
  // The one point this far in from both lines, which cross at the corner.
  const [a, b] = [side.into, end.beside];
  const det = Vec2Ops.cross(a, b);
  return Vec2Ops.add(end.corner, {
    x: (op.insetMm * b.y - along.insetMm * a.y) / det,
    y: (along.insetMm * a.x - op.insetMm * b.x) / det,
  });
}

/**
 * The op that puts a hole where it already is, within a quantum: measured from
 * the nearest straight side, and from that side's middle. Null where no side has
 * one, as on a circle.
 *
 * @throws RangeError for a place or a radius that is not finite.
 */
export function measureFromEdge(contour: CutEdge, at: Vec2, radiusMm: Mm): FromEdge | null {
  Vec2Ops.assertFiniteVec(at, 'place');
  assertFinite(radiusMm, 'radius');
  const walk = walkOf(contour);
  let nearest: FromEdge | null = null;
  let least = Number.POSITIVE_INFINITY;
  for (let edge = 0; edge < contour.anchors.length; edge++) {
    const side = sideOf(walk, edge);
    if (typeof side === 'string' || side.before === null || side.after === null) continue;
    const [from, to] = [side.before.corner, side.after.corner];
    const distance = Vec2Ops.dist(at, Vec2Ops.closestPointOnSegment(at, from, to));
    // Of two as near, the first: a hole on a diagonal is measured from one edge.
    if (distance >= least - EPS_LENGTH) continue;
    least = distance;
    const off = Vec2Ops.sub(at, Vec2Ops.midpoint(from, to));
    nearest = {
      type: 'from-edge',
      radiusMm: quantise(radiusMm),
      edge,
      insetMm: quantise(Vec2Ops.dot(off, side.into)),
      along: { from: 'middle', offsetMm: quantise(Vec2Ops.dot(off, side.way)) },
    };
  }
  return nearest;
}

/** One end of a side. */
interface SideEnd {
  /** Where its line meets the line of the edge beside it. */
  readonly corner: Vec2;
  /** Into the leather from the edge beside it, a unit vector; null where that is a curve. */
  readonly beside: Vec2 | null;
}

/** A straight side: its two directions, unit vectors, and its ends, null where it has no corner. */
interface Side {
  /** The way the contour runs along it. */
  readonly way: Vec2;
  readonly into: Vec2;
  readonly before: SideEnd | null;
  readonly after: SideEnd | null;
}

const middleOf = ({ before, after }: Side): Vec2 | null =>
  before === null || after === null ? null : Vec2Ops.midpoint(before.corner, after.corner);

/** A contour ready to be walked: how far along it each segment starts, and which way in is. */
interface Walk {
  readonly segments: readonly Segment[];
  readonly starts: readonly Mm[];
  readonly lengthMm: Mm;
  readonly anchors: readonly (Mm | null)[];
  /** Into the leather, from an edge running this way. */
  readonly inwards: (way: Vec2) => Vec2;
}

function walkOf({ path, anchors, role }: CutEdge): Walk {
  const segments: Segment[] = [];
  const starts: Mm[] = [];
  let lengthMm = 0;
  for (const segment of path.segments) {
    const length = SegmentOps.length(segment);
    // A rounding too small to be one is no edge between two others.
    if (!approxZero(length, EPS_LENGTH)) {
      segments.push(segment);
      starts.push(lengthMm);
    }
    lengthMm += length;
  }
  // D6: on the left of an outline drawn anticlockwise, on the right of a
  // cut-out drawn so.
  const onLeft = PathOps.signedArea(path) > 0 === (role === 'outer');
  return {
    segments,
    starts,
    lengthMm,
    // An open line has no inside to measure into, and a speck no edges.
    anchors: path.closed && segments.length > 0 ? anchors : [],
    inwards: (way) => (onLeft ? Vec2Ops.perp(way) : Vec2Ops.negate(Vec2Ops.perp(way))),
  };
}

function sideOf(walk: Walk, edge: number): Side | EdgePlacementRefusal {
  const { segments, anchors, inwards } = walk;
  const from = anchors[edge] ?? null;
  const to = anchors[(edge + 1) % anchors.length] ?? null;
  if (from === null || to === null) return 'missing';

  const [start, end] = [cornerAt(walk, from), cornerAt(walk, to)];
  // From the segment that leaves the one corner to the segment that comes into
  // the other, past the contour's start where that lies between them.
  const n = segments.length;
  const count = (end.incoming - start.outgoing + 1 + n) % n;
  let first: LineSegment | null = null;
  let last: LineSegment | null = null;
  for (let i = 0; i < count; i++) {
    const segment = segments[(start.outgoing + i) % n]!;
    if (segment.kind !== 'line' || (last !== null && !runsOn(last, segment))) return 'not-straight';
    first ??= segment;
    last = segment;
  }
  if (first === null || last === null) return 'not-straight';

  const way = Vec2Ops.normalise(Vec2Ops.sub(last.b, first.a));
  return {
    way,
    into: inwards(way),
    before: endOf(walk, start, 'before'),
    after: endOf(walk, end, 'after'),
  };
}

/** What meets at a corner: the segment that comes into it, the one that leaves, and its rounding. */
interface Corner {
  readonly incoming: number;
  readonly outgoing: number;
  /** The arc between the two; null at a sharp corner. */
  readonly rounding: Segment | null;
}

function cornerAt({ segments, starts, lengthMm }: Walk, at: Mm): Corner {
  const n = segments.length;
  // At a point, where one segment starts and the one before it ends; the first
  // point is the last corner, at the contour's full length.
  let point = 0;
  let away = Math.abs(at - lengthMm);
  for (const [i, start] of starts.entries()) {
    if (Math.abs(at - start) >= away) continue;
    [point, away] = [i, Math.abs(at - start)];
  }
  // Or in the middle of its rounding, whichever is nearer: the two are told
  // apart even where the rounding is hardly longer than nothing.
  const on = Math.max(
    0,
    starts.findLastIndex((start) => start <= at),
  );
  const middle = starts[on]! + SegmentOps.length(segments[on]!) / 2;
  if (approxZero(away, EPS_LENGTH) && away <= Math.abs(at - middle)) {
    return { incoming: (point - 1 + n) % n, outgoing: point, rounding: null };
  }
  return { incoming: (on - 1 + n) % n, outgoing: (on + 1) % n, rounding: segments[on]! };
}

/** The end of the side that leaves a corner (`before` it), or that comes into it (`after`). */
function endOf(
  { segments, inwards }: Walk,
  corner: Corner,
  end: 'before' | 'after',
): SideEnd | null {
  const { rounding } = corner;
  const [coming, leaving] = [segments[corner.incoming]!, segments[corner.outgoing]!];
  const isBefore = end === 'before';

  if (rounding === null) {
    const beside = isBefore ? coming : leaving;
    const isEdge = beside.kind === 'line' && !isParallel(coming, leaving);
    return {
      corner: SegmentOps.start(leaving),
      beside: isEdge ? inwards(SegmentOps.tangentAt(beside, 0)) : null,
    };
  }

  const [runsIn, runsOut] = [runsOn(coming, rounding), runsOn(rounding, leaving)];
  // A curve that does not run on into the side ends it, as a point does.
  if (!(isBefore ? runsOut : runsIn)) {
    return {
      corner: isBefore ? SegmentOps.start(leaving) : SegmentOps.end(coming),
      beside: null,
    };
  }
  // Two lines that a rounding turns by half a circle or more do not meet past it.
  if (rounding.kind !== 'arc' || !runsIn || !runsOut) return null;
  const turn = Math.abs(rounding.sweepAngle);
  if (turn >= Math.PI - EPS_ANGLE) return null;

  const reach = rounding.radius * Math.tan(turn / 2);
  const wayIn = SegmentOps.tangentAt(rounding, 0);
  return {
    corner: Vec2Ops.add(SegmentOps.start(rounding), Vec2Ops.scale(wayIn, reach)),
    beside: inwards(isBefore ? wayIn : SegmentOps.tangentAt(rounding, 1)),
  };
}

/** Whether one segment goes on into the next without turning, by the test that finds corners. */
function runsOn(from: Segment, to: Segment): boolean {
  const [a, b] = [SegmentOps.tangentAt(from, 1), SegmentOps.tangentAt(to, 0)];
  return approxZero(Vec2Ops.cross(a, b), EPS_ANGLE) && Vec2Ops.dot(a, b) > 0;
}

/** Whether two segments leave one line where they meet, straight on or straight back. */
function isParallel(from: Segment, to: Segment): boolean {
  const [a, b] = [SegmentOps.tangentAt(from, 1), SegmentOps.tangentAt(to, 0)];
  return approxZero(Vec2Ops.cross(a, b), EPS_ANGLE);
}
