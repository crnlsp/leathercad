import {
  COORDINATE_LIMIT_MM,
  EPS_ANGLE,
  EPS_LENGTH,
  QUANTUM_MM,
  approxZero,
  asFiled,
  assertFinite,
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
  return typeof side === 'string' ? side : placeOn(side, op);
}

function placeOn(side: Side, { insetMm, along }: FromEdge): Vec2 | EdgePlacementRefusal {
  if (along.from === 'middle') {
    const middle = middleOf(side);
    if (middle === null) return 'no-corner';
    const foot = Vec2Ops.add(middle, Vec2Ops.scale(side.way, along.offsetMm));
    return Vec2Ops.add(foot, Vec2Ops.scale(side.into, insetMm));
  }

  const end = side[along.side];
  if (end === null || end.beside === null) return 'no-corner';
  // The one point this far in from both lines, which cross at the corner.
  const [a, b] = [side.into, end.beside];
  const det = Vec2Ops.cross(a, b);
  return Vec2Ops.add(end.corner, {
    x: (insetMm * b.y - along.insetMm * a.y) / det,
    y: (along.insetMm * a.x - insetMm * b.x) / det,
  });
}

/** What a place along a side is measured from: its middle, or the edge beside it at one end. */
export type AlongFrom = 'middle' | 'before' | 'after';

/** The order they are tried in: a middle is what a maker measures from first. */
const ALONG: readonly AlongFrom[] = ['middle', 'before', 'after'];

/** What lies beside a side at one end, which a hole can be measured in from as well. */
export interface EdgeBeside {
  /** The edge it is part of: a curve further on, it can be the same one at both ends. */
  readonly edge: number;
  /** Into the leather from it, a unit vector. */
  readonly into: Vec2;
}

/** A side a hole can be placed from, where it is drawn: to choose it, and to light it up. */
export interface StraightEdge {
  readonly edge: number;
  /** Its straight part, between the roundings, the way the contour runs. */
  readonly from: Vec2;
  readonly to: Vec2;
  /** Into the leather from it, a unit vector. */
  readonly into: Vec2;
  /** What is beside it at each end, where a hole can be measured in from that too. */
  readonly beside: { readonly before: EdgeBeside | null; readonly after: EdgeBeside | null };
}

/**
 * The sides of a contour a hole can be placed from, in their order. Not a
 * curve, and not one between two half-round ends, which has no corner for any
 * distance along it to start at.
 */
export function straightEdges(contour: CutEdge): readonly StraightEdge[] {
  const n = contour.anchors.length;
  const beside = (end: SideEnd | null, edge: number): EdgeBeside | null =>
    end === null || end.beside === null ? null : { edge: edge % n, into: end.beside };
  return sidesOf(walkOf(contour)).map(({ edge, side }) => ({
    edge,
    from: side.from,
    to: side.to,
    into: side.into,
    beside: { before: beside(side.before, edge - 1 + n), after: beside(side.after, edge + 1) },
  }));
}

/** The side nearest a place, and how far from it that is; null where no side is straight. */
export function nearestEdge(
  contour: CutEdge,
  at: Vec2,
): { readonly edge: number; readonly distanceMm: Mm } | null {
  Vec2Ops.assertFiniteVec(at, 'place');
  let nearest: { edge: number; distanceMm: Mm } | null = null;
  for (const { edge, side } of sidesOf(walkOf(contour))) {
    const from = side.before?.corner ?? side.from;
    const to = side.after?.corner ?? side.to;
    const distanceMm = Vec2Ops.dist(at, Vec2Ops.closestPointOnSegment(at, from, to));
    // Of two as near, the first: a hole on a diagonal is measured from one edge.
    if (nearest !== null && distanceMm >= nearest.distanceMm - EPS_LENGTH) continue;
    nearest = { edge, distanceMm };
  }
  return nearest;
}

/**
 * The op that puts a hole where it already is: measured from the nearest
 * straight side unless another is said, and from that side's middle, or the end
 * of it that has an edge beside it where it has no middle. Null where no side is
 * straight, as on a circle.
 *
 * @throws RangeError for a place or a radius that is not finite.
 */
export function measureFromEdge(
  contour: CutEdge,
  at: Vec2,
  radiusMm: Mm,
  edge = nearestEdge(contour, at)?.edge,
): FromEdge | null {
  assertFinite(radiusMm, 'radius');
  if (edge === undefined) return null;
  for (const from of ALONG) {
    const op = measureOnEdge(contour, edge, from, at, radiusMm);
    if (op !== null) return op;
  }
  return null;
}

/**
 * The op that puts a hole where it already is, measured from this side and this
 * part of it; null where nothing can be, or no file could hold it. Kept as a file keeps it and not on the
 * storage grid, which would move the hole by up to a quantum each time what it
 * is measured from is changed.
 *
 * @throws RangeError for a place or a radius that is not finite.
 */
export function measureOnEdge(
  contour: CutEdge,
  edge: number,
  from: AlongFrom,
  at: Vec2,
  radiusMm: Mm,
): FromEdge | null {
  Vec2Ops.assertFiniteVec(at, 'place');
  assertFinite(radiusMm, 'radius');
  const side = sideOf(walkOf(contour), edge);
  if (typeof side === 'string') return null;
  const along = alongOf(side, from);
  if (along === null) return null;
  const off = Vec2Ops.sub(at, along.origin);
  const distance = asFiled(Vec2Ops.dot(off, along.way));
  const op: FromEdge = {
    type: 'from-edge',
    radiusMm: asFiled(radiusMm),
    edge,
    insetMm: asFiled(Vec2Ops.dot(off, side.into)),
    along:
      from === 'middle'
        ? { from, offsetMm: distance }
        : { from: 'side', side: from, insetMm: distance },
  };
  // Two edges all but parallel can meet, and an edge have its middle, farther
  // off than a file holds.
  if (Math.max(Math.abs(op.insetMm), Math.abs(distance)) > COORDINATE_LIMIT_MM) return null;
  // From an edge all but in line with this one, two distances hardly tell one
  // place from the next.
  const back = placeOn(side, op);
  return typeof back !== 'string' && Vec2Ops.dist(back, at) < QUANTUM_MM ? op : null;
}

/**
 * The op for a hole moved by `delta`: from the same side, and from the same part
 * of it. Null where it has no place to be moved from.
 *
 * @throws RangeError for a distance that is not finite.
 */
export function moveOnEdge(contour: CutEdge, op: FromEdge, delta: Vec2): FromEdge | null {
  Vec2Ops.assertFiniteVec(delta, 'delta');
  const side = sideOf(walkOf(contour), op.edge);
  if (typeof side === 'string') return null;
  const along = alongOf(side, op.along.from === 'middle' ? 'middle' : op.along.side);
  if (along === null) return null;
  const further = Vec2Ops.dot(delta, along.way);
  return {
    ...op,
    insetMm: asFiled(op.insetMm + Vec2Ops.dot(delta, side.into)),
    along:
      op.along.from === 'middle'
        ? { ...op.along, offsetMm: asFiled(op.along.offsetMm + further) }
        : { ...op.along, insetMm: asFiled(op.along.insetMm + further) },
  };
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
  /** Where its straight part starts and stops. */
  readonly from: Vec2;
  readonly to: Vec2;
  /** The way the contour runs along it. */
  readonly way: Vec2;
  readonly into: Vec2;
  readonly before: SideEnd | null;
  readonly after: SideEnd | null;
}

const middleOf = ({ before, after }: Side): Vec2 | null =>
  before === null || after === null ? null : Vec2Ops.midpoint(before.corner, after.corner);

/** What a distance along a side starts at and which way it grows, as `placeOn` reads it. */
function alongOf(
  side: Side,
  from: AlongFrom,
): { readonly origin: Vec2; readonly way: Vec2 } | null {
  if (from === 'middle') {
    const origin = middleOf(side);
    return origin === null ? null : { origin, way: side.way };
  }
  const end = side[from];
  return end === null || end.beside === null ? null : { origin: end.corner, way: end.beside };
}

/** Every side that is straight and has somewhere for a distance along it to start. */
function sidesOf(walk: Walk): readonly { readonly edge: number; readonly side: Side }[] {
  return walk.anchors.flatMap((_, edge) => {
    const side = sideOf(walk, edge);
    if (typeof side === 'string') return [];
    const isMeasured = ALONG.some((from) => alongOf(side, from) !== null);
    return isMeasured ? [{ edge, side }] : [];
  });
}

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
    from: first.a,
    to: last.b,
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

/**
 * The segment a distance along the contour is on, by halving: every corner is
 * looked up, and a traced outline has a thousand, on as many segments.
 */
function segmentAt(starts: readonly Mm[], at: Mm): number {
  let [low, high] = [0, starts.length];
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (starts[middle]! <= at) low = middle;
    else high = middle;
  }
  return low;
}

function cornerAt({ segments, starts, lengthMm }: Walk, at: Mm): Corner {
  const n = segments.length;
  const on = segmentAt(starts, at);
  // At a point, where one segment starts and the one before it ends: the nearer
  // end of the one it is on. The first point is the last corner, at the
  // contour's full length.
  const [since, until] = [Math.abs(at - starts[on]!), Math.abs(at - (starts[on + 1] ?? lengthMm))];
  const [point, away] = since <= until ? [on, since] : [(on + 1) % n, until];
  // Or in the middle of its rounding, whichever is nearer: the two are told
  // apart even where the rounding is hardly longer than nothing.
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
