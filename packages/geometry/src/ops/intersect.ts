import { approxLte, approxZero, EPS_ANGLE, EPS_PARAM, EPS_POINT } from '@leathercad/core';

import { flattenedParameters, flattenSegment, type Path } from '../path/index.js';
import {
  ArcOps,
  bbox,
  isDegenerate,
  pointAt,
  type ArcSegment,
  type LineSegment,
  type Segment,
} from '../segment/index.js';
import { rootsInUnitInterval, solveQuadratic } from '../polynomial.js';
import type { Rect } from '../rect.js';
import { EXPORT_TOLERANCE_MM } from '../tolerance.js';
import { add, cross, dist, dot, lenSq, scale, sub, type Vec2 } from '../vec2.js';

/** A point where two curves meet, with the parameter on each. */
export interface Intersection {
  readonly point: Vec2;
  /**
   * Parameter on the first curve. On a segment this is `0..1`. On a path the
   * integer part is the segment index and the fraction is the parameter
   * within it, so `2.5` is halfway along the third segment.
   */
  readonly tA: number;
  readonly tB: number;
}

/**
 * Where two segments meet.
 *
 * Analytic for line/line, line/arc and arc/arc — the common cases, and exact.
 * Anything involving a cubic is located on the flattened polylines and then
 * polished by Newton iteration on the true parametric forms, so the returned
 * point sits on both curves rather than on their approximations.
 *
 * Collinear overlapping segments have infinitely many intersections; the
 * overlap endpoints are returned instead, which is the only finite answer that
 * loses nothing. See docs/geometry.md §7.
 */
export function intersectSegments(a: Segment, b: Segment): Intersection[] {
  // De-duplicated here rather than in each branch, so a segment and a path
  // report the same crossing count for the same geometry. A collinear overlap
  // shorter than EPS_POINT is one point, not two.
  const out: Intersection[] = [];
  for (const hit of dispatch(a, b)) push(out, hit);
  return out;
}

function dispatch(a: Segment, b: Segment): Intersection[] {
  if (a.kind === 'line' && b.kind === 'line') return lineLine(a, b);
  if (a.kind === 'line' && b.kind === 'arc') return lineArc(a, b, false);
  if (a.kind === 'arc' && b.kind === 'line') return lineArc(b, a, true);
  if (a.kind === 'arc' && b.kind === 'arc') return arcArc(a, b);

  return refined(a, b);
}

/**
 * Where two paths meet, with segment indices in the parameters' integer parts.
 *
 * Only segments whose boxes overlap to EPS_POINT are tested, in the order of
 * `a`'s segments and then `b`'s, so the first crossing found at a place is
 * the one kept, as when every pair was visited.
 */
export function intersectPaths(a: Path, b: Path): Intersection[] {
  const out: Intersection[] = [];
  const kept = new Map<string, Vec2[]>();
  const near = overlappingBoxes(a.segments.map(bbox), b.segments.map(bbox));

  for (let i = 0; i < a.segments.length; i++) {
    for (const j of near[i]!) {
      for (const hit of intersectSegments(a.segments[i]!, b.segments[j]!)) {
        if (keptNear(kept, hit.point)) continue;
        keep(kept, hit.point);
        out.push({ point: hit.point, tA: i + hit.tA, tB: j + hit.tB });
      }
    }
  }

  return out;
}

/**
 * `push`'s rule — a crossing within EPS_POINT of one already kept is the same
 * crossing — looked up in the cells around the point rather than against every
 * crossing kept. A path laid over itself, as a hole set lies on its stitch
 * line, crosses at every vertex, and scanning them all made that quadratic.
 *
 * A bucket size, not a tolerance: any cell much wider than EPS_POINT finds the
 * same neighbours, since two points closer than that are never more than one
 * cell apart. A NaN coordinate makes a cell no other point is near, as `dist`
 * makes it near nothing.
 */
const KEPT_CELL_MM = 1;

const cellOf = (p: Vec2): [number, number] => [
  Math.floor(p.x / KEPT_CELL_MM),
  Math.floor(p.y / KEPT_CELL_MM),
];

function keptNear(kept: ReadonlyMap<string, readonly Vec2[]>, p: Vec2): boolean {
  const [cx, cy] = cellOf(p);
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      if (kept.get(`${cx + dx},${cy + dy}`)?.some((q) => dist(q, p) < EPS_POINT)) return true;
    }
  }
  return false;
}

function keep(kept: Map<string, Vec2[]>, p: Vec2): void {
  const key = cellOf(p).join(',');
  const cell = kept.get(key);
  if (cell === undefined) kept.set(key, [p]);
  else cell.push(p);
}

interface Boxed {
  readonly box: Rect;
  readonly index: number;
  readonly inA: boolean;
}

/**
 * For each box of `a`, the indices of `b`'s that overlap it by `boxesOverlap`,
 * ascending: exactly the pairs testing every one would keep (PERF-004). Sweep
 * and prune along x — boxes in order of their left edge, each met against
 * those still open — so two real outlines, mostly far apart, cost about their
 * segment counts rather than their product.
 */
function overlappingBoxes(a: readonly Rect[], b: readonly Rect[]): number[][] {
  const near: number[][] = a.map(() => []);
  const boxed: Boxed[] = [
    ...a.map((box, index) => ({ box, index, inA: true })),
    ...b.map((box, index) => ({ box, index, inA: false })),
  ]
    // A NaN coordinate fails every comparison in `boxesOverlap`, so the box
    // meets nothing; left in, it would leave the sort's order undefined.
    .filter(({ box }) => !hasNaN(box))
    .sort((p, q) => (p.box.minX < q.box.minX ? -1 : p.box.minX > q.box.minX ? 1 : 0));

  let openA: Boxed[] = [];
  let openB: Boxed[] = [];
  for (const entry of boxed) {
    // `boxesOverlap`'s own test along x. Left edges only grow from here, so a
    // box this one has passed meets nothing still to come.
    const reaches = (o: Boxed): boolean => entry.box.minX <= o.box.maxX + EPS_POINT;
    openA = openA.filter(reaches);
    openB = openB.filter(reaches);

    if (entry.inA) {
      for (const o of openB) if (boxesOverlap(entry.box, o.box)) near[entry.index]!.push(o.index);
      openA.push(entry);
    } else {
      for (const o of openA) if (boxesOverlap(o.box, entry.box)) near[o.index]!.push(entry.index);
      openB.push(entry);
    }
  }

  for (const indices of near) indices.sort((p, q) => p - q);
  return near;
}

const hasNaN = (r: Rect): boolean =>
  Number.isNaN(r.minX) || Number.isNaN(r.minY) || Number.isNaN(r.maxX) || Number.isNaN(r.maxY);

/**
 * Where a path crosses itself.
 *
 * Consecutive segments share a vertex by construction, and a closed path's
 * last and first do too. Reporting those would make every path
 * self-intersecting, so neighbours are skipped — and two segments with only
 * sides of no length between them are neighbours too.
 *
 * A path of `EVERY_PAIR_BELOW` segments or more tests only the pairs that
 * could touch (PERF-006), in the order every pair was, so the first crossing
 * found at a place is the one kept, as before; and a crossing is checked
 * against those kept near it, as in `intersectPaths`, so a path that crosses
 * itself thousands of times is not quadratic in them.
 */
export function selfIntersections(p: Path): Intersection[] {
  const out: Intersection[] = [];
  const kept = new Map<string, Vec2[]>();
  const n = p.segments.length;

  // A side of no length — a repeated vertex — joins the segments either side
  // of it rather than parting them, so neighbours are counted among the
  // segments that have a length, by rank: the repeat is not a crossing (QA4).
  // One without a length is never tested; whatever passes through its point
  // passes through its neighbours' ends, and is found there.
  const rank: number[] = [];
  let ranked = 0;
  for (const s of p.segments) rank.push(isDegenerate(s) ? -1 : ranked++);

  const test = (i: number, j: number): void => {
    const ri = rank[i]!;
    const rj = rank[j]!;
    if (ri < 0 || rj < 0) return;
    // `rj <= ri + 1` is this segment, a pair met from its other side already,
    // or the next segment, its neighbour; on a closed path the first and last
    // are neighbours too. Written as inequalities because the float-equality
    // rule cannot tell an array index from a millimetre, and it is right to
    // be suspicious by default.
    const adjacent = rj <= ri + 1 || (p.closed && ri < 1 && rj >= ranked - 1);
    if (adjacent) return;

    for (const hit of intersectSegments(p.segments[i]!, p.segments[j]!)) {
      if (keptNear(kept, hit.point)) continue;
      keep(kept, hit.point);
      out.push({ point: hit.point, tA: i + hit.tA, tB: j + hit.tB });
    }
  };

  const near = n < EVERY_PAIR_BELOW ? null : mayTouch(p.segments);
  for (let i = 0; i < n; i++) {
    if (near === null) for (let j = i + 1; j < n; j++) test(i, j);
    else for (const j of near[i]!) test(i, j);
  }

  return out;
}

/**
 * Below this many segments, testing every pair costs less than growing and
 * sweeping their boxes: measured, a rectangle's offset took 0.08 µs every pair
 * and 1.4 µs swept, and the two met near 20 segments. A bag of fifty
 * rectangles asks a hundred times an edit (PERF-006).
 */
export const EVERY_PAIR_BELOW = 20;

/*
 * How far outside two segments' boxes `intersectSegments` can report a place
 * they touch (PERF-006). Further apart than that, a pair has no crossing and
 * need not be tested. Each bound is taken from the tolerance it covers, with
 * room to spare: a broad phase has to be generous, not tight, since every pair
 * it lets through is tested exactly as before.
 *
 * - REACH_MM: lines touch to EPS_POINT past their ends, and two arcs whose
 *   crossings are under √EPS_POINT apart are reported at the foot between
 *   them (`halfChordSq <= EPS_POINT`), which is up to that far off a circle
 *   that small.
 * - REACH_PER_MM of a segment's size, its largest coordinate, width, height
 *   and radius together: rounding. Lines are crossed down to EPS_ANGLE from
 *   parallel, where the crossing moves by the coordinates' rounding over that
 *   angle; an arc's sweep is EPS_ANGLE wider on its radius; a line touching a
 *   circle is solved to √EPS_REL_QUADRATIC_DISCRIMINANT of its distance. The
 *   largest is Number.EPSILON / EPS_ANGLE, about 2e-7.
 * - For an arc, REACH_PER_SQ_MM of the path's scale squared, over its radius:
 *   where it crosses a line or an arc much larger than itself, the crossing is
 *   solved from squares of those lengths, and lands off the small circle by
 *   their rounding divided by its radius. An arc of no radius reaches
 *   everywhere, and its path is tested pair by pair.
 */
const REACH_MM = 4 * Math.sqrt(EPS_POINT);
const REACH_PER_MM = (64 * Number.EPSILON) / EPS_ANGLE;
const REACH_PER_SQ_MM = 1024 * Number.EPSILON;

/**
 * For each segment, the indices of those it may touch, ascending, both sides
 * of each pair and itself: every pair whose boxes, each grown by its reach,
 * overlap. Null for a path with a coordinate that is not finite — one that
 * got past the constructors — which has no box to trust: every pair may touch.
 */
function mayTouch(segments: readonly Segment[]): number[][] | null {
  const boxes = segments.map((s) => ({ s, box: bbox(s) }));
  // The largest coordinate or radius anywhere on the path.
  let scale = 0;
  for (const { s, box } of boxes) {
    scale = Math.max(scale, largestCoordinate(box), s.kind === 'arc' ? s.radius : 0);
  }

  const grown = boxes.map(({ s, box }) => {
    const size =
      largestCoordinate(box) +
      (box.maxX - box.minX) +
      (box.maxY - box.minY) +
      (s.kind === 'arc' ? s.radius : 0);
    const reach =
      REACH_MM +
      REACH_PER_MM * size +
      (s.kind === 'arc' ? (REACH_PER_SQ_MM * scale * scale) / s.radius : 0);
    return {
      minX: box.minX - reach,
      minY: box.minY - reach,
      maxX: box.maxX + reach,
      maxY: box.maxY + reach,
    };
  });

  const finite = grown.every(
    (r) =>
      Number.isFinite(r.minX) &&
      Number.isFinite(r.minY) &&
      Number.isFinite(r.maxX) &&
      Number.isFinite(r.maxY),
  );
  return finite ? overlappingBoxes(grown, grown) : null;
}

const largestCoordinate = (r: Rect): number =>
  Math.max(Math.abs(r.minX), Math.abs(r.maxX), Math.abs(r.minY), Math.abs(r.maxY));

/**
 * Line against line, symmetric by construction.
 *
 * Every tolerance below is a threshold, and a quantity computed from `a`'s
 * side lands on the other side of it from the same quantity computed from
 * `b`'s often enough for fast-check to find (Q1). Solving the pair in one
 * canonical order and swapping the parameters back makes `(a, b)` and
 * `(b, a)` the same arithmetic, so they cannot disagree.
 */
function lineLine(a: LineSegment, b: LineSegment): Intersection[] {
  if (!precedes(a, b))
    return lineLineOrdered(b, a).map(({ point, tA, tB }) => ({ point, tA: tB, tB: tA }));
  return lineLineOrdered(a, b);
}

/**
 * A total order on lines by their coordinates. Exact comparison, not
 * tolerant: it only picks which argument goes first, and two lines equal in
 * every bit give the same answer in either order anyway.
 */
function precedes(a: LineSegment, b: LineSegment): boolean {
  const ka = [a.a.x, a.a.y, a.b.x, a.b.y];
  const kb = [b.a.x, b.a.y, b.b.x, b.b.y];
  for (let i = 0; i < ka.length; i++) {
    if (ka[i]! < kb[i]!) return true;
    if (ka[i]! > kb[i]!) return false;
  }
  return true;
}

function lineLineOrdered(a: LineSegment, b: LineSegment): Intersection[] {
  const r = sub(a.b, a.a);
  const s = sub(b.b, b.a);
  const toB = sub(b.a, a.a);
  const lengthR = Math.hypot(r.x, r.y);
  const lengthS = Math.hypot(s.x, s.y);
  if (approxZero(lengthR, EPS_POINT) || approxZero(lengthS, EPS_POINT)) return [];

  // The cross product is an area, so testing it against a length epsilon is
  // dimensionally wrong and makes the parallel test depend on how big the
  // segments happen to be. Dividing by both lengths gives the sine of the
  // angle between them, which is scale-invariant and stable under a rigid
  // transform.
  const denominator = cross(r, s);
  const sine = denominator / (lengthR * lengthS);

  if (!approxZero(sine, EPS_ANGLE)) {
    const tA = cross(toB, s) / denominator;
    const tB = cross(toB, r) / denominator;

    // Within the segments to EPS_POINT of their ends, in millimetres. As a
    // parameter against EPS_PARAM the slack grew with the segment: 2e-7 mm on
    // a 200 mm side, wider than EPS_POINT, so two sides of an outline either
    // side of a corner rounded by 1.5e-7 mm read as crossing (Q25).
    if (!onSegment(tA, lengthR) || !onSegment(tB, lengthS)) return [];
    return [{ point: pointAt(a, clamp01(tA)), tA: clamp01(tA), tB: clamp01(tB) }];
  }

  // Parallel. Collinear only if each segment lies on the other's line —
  // *both* distances, not one. Measuring only b's start against a's line is
  // asymmetric: with segments of very different lengths, the deviation
  // extrapolated along the longer one crosses the epsilon while the shorter
  // one does not, and intersectSegments(a, b) then disagrees with
  // intersectSegments(b, a). fast-check found the pair.
  const offA = Math.abs(cross(toB, r) / lengthR);
  const offB = Math.abs(cross(sub(a.a, b.a), s) / lengthS);
  if (!approxZero(Math.max(offA, offB), EPS_POINT)) return [];

  // Project both spans onto a and intersect the intervals.
  const lengthSq = lenSq(r);

  const t0 = dot(toB, r) / lengthSq;
  const t1 = dot(sub(b.b, a.a), r) / lengthSq;
  const low = Math.max(0, Math.min(t0, t1));
  const high = Math.min(1, Math.max(t0, t1));

  // The overlap's length in millimetres: negative is a gap. Measured against
  // EPS_POINT, not as a parameter against EPS_PARAM — a parameter is a
  // fraction of a's length, so the same 1e-8 mm gap was a touch on a 100 mm
  // line and a miss on a 0.1 mm one.
  const overlap = (high - low) * lengthR;
  if (overlap < -EPS_POINT) return [];

  const at = (t: number): Intersection => ({
    point: pointAt(a, t),
    tA: t,
    tB: parameterOnLine(b, pointAt(a, t)),
  });

  // Touching end to end, or a gap too small to be one, is one point, not a
  // zero-length overlap.
  return approxLte(overlap, 0, EPS_POINT)
    ? [at(clamp01(Math.min(low, high)))]
    : [at(low), at(high)];
}

function lineArc(l: LineSegment, a: ArcSegment, swap: boolean): Intersection[] {
  const d = sub(l.b, l.a);
  const f = sub(l.a, a.centre);

  // |l(t) - centre|² = r², a quadratic in t.
  const roots = rootsInUnitInterval(
    solveQuadratic(lenSq(d), 2 * dot(f, d), lenSq(f) - a.radius * a.radius),
  );

  const out: Intersection[] = [];
  for (const t of roots) {
    const point = pointAt(l, t);
    const angle = Math.atan2(point.y - a.centre.y, point.x - a.centre.x);
    if (!ArcOps.containsAngle(a, angle)) continue;

    const tArc = parameterOnArc(a, angle);
    push(out, swap ? { point, tA: tArc, tB: t } : { point, tA: t, tB: tArc });
  }

  return out;
}

function arcArc(a: ArcSegment, b: ArcSegment): Intersection[] {
  const between = sub(b.centre, a.centre);
  const centreDistance = Math.hypot(between.x, between.y);

  // Concentric circles either coincide everywhere or nowhere; neither is a
  // finite set of crossings.
  if (approxZero(centreDistance, EPS_POINT)) return [];

  const sum = a.radius + b.radius;
  const difference = Math.abs(a.radius - b.radius);
  if (centreDistance > sum + EPS_POINT || centreDistance < difference - EPS_POINT) return [];

  // Distance from a's centre to the radical line, then the half-chord.
  const along =
    (centreDistance * centreDistance - b.radius * b.radius + a.radius * a.radius) /
    (2 * centreDistance);
  const halfChordSq = a.radius * a.radius - along * along;

  const unit = scale(between, 1 / centreDistance);
  const foot = add(a.centre, scale(unit, along));

  // Tangency: one point, and the fragile case — a negative half-chord here is
  // rounding noise around zero, not a miss.
  const candidates: Vec2[] =
    halfChordSq <= EPS_POINT
      ? [foot]
      : [
          add(foot, vec2(-unit.y, unit.x, Math.sqrt(halfChordSq))),
          add(foot, vec2(unit.y, -unit.x, Math.sqrt(halfChordSq))),
        ];

  const out: Intersection[] = [];
  for (const point of candidates) {
    const angleA = Math.atan2(point.y - a.centre.y, point.x - a.centre.x);
    const angleB = Math.atan2(point.y - b.centre.y, point.x - b.centre.x);
    if (!ArcOps.containsAngle(a, angleA) || !ArcOps.containsAngle(b, angleB)) continue;

    push(out, { point, tA: parameterOnArc(a, angleA), tB: parameterOnArc(b, angleB) });
  }

  return out;
}

/**
 * Flatten to find candidates, then polish each on the true curves.
 *
 * The flattened crossing is only as accurate as the tolerance; Newton on the
 * parametric forms brings it below EPS_POINT, which is what makes the result
 * usable for trimming rather than merely for detection.
 */
function refined(a: Segment, b: Segment): Intersection[] {
  // The export tolerance is the budget for locating candidates; Newton then
  // polishes each one to EPS_POINT on the true curves, so this only has to be
  // fine enough not to miss a crossing.
  const flatA = flattenSegment(a, EXPORT_TOLERANCE_MM);
  const flatB = flattenSegment(b, EXPORT_TOLERANCE_MM);
  // Only once two chords cross, which most pairs never do.
  let paramsA: readonly number[] | undefined;
  let paramsB: readonly number[] | undefined;

  const out: Intersection[] = [];
  for (let i = 0; i < flatA.length - 1; i++) {
    for (let j = 0; j < flatB.length - 1; j++) {
      const guess = lineLine(
        { kind: 'line', a: flatA[i]!, b: flatA[i + 1]! },
        { kind: 'line', a: flatB[j]!, b: flatB[j + 1]! },
      );
      if (guess.length === 0) continue;

      // Where the two chords crossed, on the curves themselves. Guessed from
      // the chords' indices it was millimetres out on a cubic, whose chords
      // are not evenly spaced, and Newton never came back from there (#424).
      paramsA ??= flattenedParameters(a, EXPORT_TOLERANCE_MM);
      paramsB ??= flattenedParameters(b, EXPORT_TOLERANCE_MM);
      const tA = lerpNumber(paramsA[i]!, paramsA[i + 1]!, guess[0]!.tA);
      const tB = lerpNumber(paramsB[j]!, paramsB[j + 1]!, guess[0]!.tB);
      const polished = newton(a, b, tA, tB);
      if (polished !== undefined) push(out, polished);
    }
  }

  return out;
}

/** Two-dimensional Newton on A(tA) − B(tB) = 0. */
function newton(a: Segment, b: Segment, startA: number, startB: number): Intersection | undefined {
  let tA = startA;
  let tB = startB;

  for (let step = 0; step < 24; step++) {
    const pa = pointAt(a, tA);
    const pb = pointAt(b, tB);
    const error = sub(pa, pb);

    if (Math.hypot(error.x, error.y) < EPS_POINT / 10) {
      return { point: pa, tA: clamp01(tA), tB: clamp01(tB) };
    }

    // J = [A'(tA), −B'(tB)]; solve J·Δ = −error.
    const da = derivative(a, tA);
    const db = derivative(b, tB);
    const determinant = cross(da, scale(db, -1));
    if (approxZero(determinant, EPS_PARAM)) return undefined;

    // Clamped rather than abandoned: a step may overshoot the end of a curve
    // on the way to a crossing that is genuinely there.
    tA = clamp01(tA - cross(error, scale(db, -1)) / determinant);
    tB = clamp01(tB - cross(da, error) / determinant);
  }

  // Ran out of iterations without the two points meeting: the flattened
  // candidate was a near miss, not a crossing.
  return undefined;
}

/**
 * The true derivative with respect to `t`, by central difference.
 *
 * Not `tangentAt`, which returns a *unit* tangent: Newton needs the actual
 * rate of change, and on a 20 mm line those differ by a factor of twenty.
 * Using the unit tangent made every step overshoot and no cubic intersection
 * ever converged.
 */
function derivative(s: Segment, t: number): Vec2 {
  // eslint-disable-next-line no-restricted-syntax -- a finite-difference step, not a tolerance
  const h = 1e-6;
  const lo = Math.max(0, t - h);
  const hi = Math.min(1, t + h);

  return scale(sub(pointAt(s, hi), pointAt(s, lo)), 1 / (hi - lo));
}

function parameterOnArc(a: ArcSegment, angle: number): number {
  let delta = angle - a.startAngle;
  // Bring the difference onto the same turn as the sweep.
  while (delta * Math.sign(a.sweepAngle) < 0) delta += Math.sign(a.sweepAngle) * Math.PI * 2;
  return clamp01(delta / a.sweepAngle);
}

function parameterOnLine(l: LineSegment, p: Vec2): number {
  const r = sub(l.b, l.a);
  const lengthSq = lenSq(r);
  return approxZero(lengthSq, EPS_POINT) ? 0 : clamp01(dot(sub(p, l.a), r) / lengthSq);
}

/** Adds a crossing unless one is already recorded at the same place. */
function push(out: Intersection[], hit: Intersection): void {
  if (out.some((h) => dist(h.point, hit.point) < EPS_POINT)) return;
  out.push(hit);
}

function boxesOverlap(a: Rect, b: Rect): boolean {
  return (
    a.minX <= b.maxX + EPS_POINT &&
    b.minX <= a.maxX + EPS_POINT &&
    a.minY <= b.maxY + EPS_POINT &&
    b.minY <= a.maxY + EPS_POINT
  );
}

/** A parameter on a segment of this length, to within EPS_POINT of either end. */
const onSegment = (t: number, lengthMm: number): boolean =>
  t * lengthMm >= -EPS_POINT && (t - 1) * lengthMm <= EPS_POINT;
const lerpNumber = (from: number, to: number, t: number): number => from + (to - from) * t;
const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));
const vec2 = (x: number, y: number, s: number): Vec2 => ({ x: x * s, y: y * s });
