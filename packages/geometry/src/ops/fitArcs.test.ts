import { EPS_POINT } from '@leathercad/core';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { arbCubicSegment, arbRigidTransform } from '../../test/arbitraries.js';
import { fromScale } from '../mat2x3.js';
import { distanceToPath, unsafePath, type Path } from '../path/index.js';
import {
  CubicOps,
  cubic,
  end,
  pointAt,
  start,
  tangentAt,
  type CubicSegment,
  type Segment,
} from '../segment/index.js';
import { ellipse } from '../shapes.js';
import { EXPORT_TOLERANCE_MM } from '../tolerance.js';
import { add, dist, dot, len, scale, sub, vec, type Vec2 } from '../vec2.js';

import { fitArcs, type ArcFit } from './fitArcs.js';

/**
 * Fewer runs than the cheaper properties elsewhere: each fits a cubic of up
 * to 2 m with wild handles into some 65 pieces, and the tolerance check
 * measures every one of them against a densely sampled reference.
 */
const RUNS = { numRuns: 200 };
const HEAVY_RUNS = { numRuns: 100 };
const TOLERANCE = EXPORT_TOLERANCE_MM;

/** The fitted pieces as one path, for measuring against. */
const asPath = (fit: ArcFit): Path => unsafePath(fit.pieces.map((piece) => piece.segment));

/** Many more samples than the fitter takes, so a peak between its samples shows. */
const SAMPLES = 400;
const samplesOf = (s: Segment): Vec2[] =>
  Array.from({ length: SAMPLES + 1 }, (_, i) => pointAt(s, i / SAMPLES));

/** The furthest any point of the cubic lies from the fit. */
const cubicToFit = (c: Segment, fit: ArcFit): number => {
  // A cubic of four coincident points is fitted by nothing, and is nothing to miss.
  if (fit.pieces.length === 0) return 0;
  const fitted = asPath(fit);
  return Math.max(...samplesOf(c).map((p) => distanceToPath(fitted, p)));
};

/** How close the reference settles: far below any tolerance it is held to. */
const SETTLED_MM = 1e-9;

/**
 * Distance to the cubic, exact to `SETTLED_MM` wherever the curve runs back
 * over itself.
 *
 * The engine's nearest-point search brackets one minimum on a coarse sweep,
 * which is right for picking but not as a reference: on a needle or a loop it
 * settles on the wrong branch and overstates the distance. So did this
 * reference, when it refined a bracket around the nearest of 1024 samples: at
 * the tip of a fold two samples sat almost equally near, the nearer by a hair
 * bracketed the wrong side, and it said 0.0055 mm where the curve came within
 * 0.0001 (#384).
 *
 * Branch and bound on the curve itself. A cubic lies in the hull of its
 * control points, so no point of it is further from its chord than the
 * further of its two inner control points, its flatness; no point of a piece
 * is nearer than its chord less that. A piece that cannot beat the nearest
 * point found so far is left; any other is halved, nearer half first, until
 * it is flatter than `SETTLED_MM`. Flatness falls with the square of a
 * piece's length, so only a few pieces near the answer stay open at each
 * halving. Every distance kept is to a point of the curve, or within
 * `SETTLED_MM` over one, so the reference can only overstate, by that; and no
 * piece that could hold a nearer point is ever left, however many times the
 * curve passes.
 */
function distanceToCubic(c: CubicSegment): (p: Vec2) => number {
  return (p) => nearestOn(c, p, Math.min(dist(c.p0, p), dist(c.p3, p)));
}

/** The nearer of `best` and the nearest point of `s` to `p`. */
function nearestOn(s: CubicSegment, p: Vec2, best: number): number {
  const flatness = Math.max(toChord(s.p1, s.p0, s.p3), toChord(s.p2, s.p0, s.p3));
  const toLine = toChord(p, s.p0, s.p3);
  if (toLine - flatness >= best) return best;
  // Flat: the piece runs from one end of its chord to the other within its
  // flatness of it, so it passes within that of every point of the chord.
  if (flatness <= SETTLED_MM) return Math.min(best, toLine + flatness);
  const nearest = Math.min(best, dist(s.p0, p), dist(s.p3, p));

  const [first, second] = CubicOps.split(s, 0.5);
  const firstIsNearer = toChord(p, first.p0, first.p3) <= toChord(p, second.p0, second.p3);
  const [near, far] = firstIsNearer ? [first, second] : [second, first];
  return nearestOn(far, p, nearestOn(near, p, nearest));
}

/** The distance from `p` to the segment from `a` to `b`. */
function toChord(p: Vec2, a: Vec2, b: Vec2): number {
  const ab = sub(b, a);
  const lengthSq = dot(ab, ab);
  const t = lengthSq === 0 ? 0 : Math.min(1, Math.max(0, dot(sub(p, a), ab) / lengthSq));
  return dist(p, add(a, scale(ab, t)));
}

/** The furthest any point of the fit lies from the cubic, 10 intervals to a piece. */
const fitToCubic = (c: CubicSegment, fit: ArcFit): number => {
  const toCurve = distanceToCubic(c);
  return Math.max(
    0,
    ...fit.pieces.flatMap(({ segment }) =>
      Array.from({ length: 11 }, (_, i) => toCurve(pointAt(segment, i / 10))),
    ),
  );
};

/** A quarter of a circle of radius 50, as the export writes arcs: one cubic. */
const quarterCircle = cubic(vec(50, 0), vec(50, 27.614), vec(27.614, 50), vec(0, 50));

describe('fitArcs', () => {
  describe('examples', () => {
    it('fits a quarter circle with arcs of its own radius', () => {
      const fit = fitArcs(quarterCircle, TOLERANCE);

      expect(fit.pieces.length).toBeGreaterThan(0);
      for (const { segment } of fit.pieces) {
        expect(segment.kind).toBe('arc');
        // Each within 2.5% of 50 mm, as the cubic's own bend is: a short arc
        // follows the cubic, not the circle the cubic stands for.
        if (segment.kind === 'arc') expect(Math.abs(segment.radius / 50 - 1)).toBeLessThan(0.025);
      }
      expect(cubicToFit(quarterCircle, fit)).toBeLessThanOrEqual(TOLERANCE);
    });

    it('fits a straight cubic with straight lines', () => {
      const straight = cubic(vec(0, 0), vec(10, 5), vec(30, 15), vec(100, 50));
      const fit = fitArcs(straight, TOLERANCE);

      expect(fit.pieces.every((piece) => piece.segment.kind === 'line')).toBe(true);
      expect(start(fit.pieces[0]!.segment)).toEqual(straight.p0);
      expect(end(fit.pieces.at(-1)!.segment)).toEqual(straight.p3);
      expect(fit.sharpestBend.left).toBeCloseTo(0, 12);
      expect(fit.sharpestBend.right).toBeCloseTo(0, 12);
    });

    it('fits an S-curve, bending each way in turn', () => {
      const s = cubic(vec(0, 0), vec(40, 40), vec(60, -40), vec(100, 0));
      const fit = fitArcs(s, TOLERANCE);

      expect(fit.sharpestBend.left).toBeGreaterThan(0);
      expect(fit.sharpestBend.right).toBeGreaterThan(0);
      expect(cubicToFit(s, fit)).toBeLessThanOrEqual(TOLERANCE);
    });

    it('reads the sharpest bend of an ellipse at the ends of its long axis', () => {
      // An 80 × 40 ellipse is tightest at (±80, 0), where its radius of
      // curvature is b²/a = 20 mm; at (0, ±40) it is a²/b = 160 mm.
      const quarters = ellipse(vec(0, 0), 80, 40, 0).segments;
      const sharpest = Math.max(
        ...quarters.map((q) => (q.kind === 'cubic' ? fitArcs(q, TOLERANCE).sharpestBend.left : 0)),
      );

      // Counter-clockwise, so the whole ring bends left — and never right.
      expect(1 / sharpest).toBeCloseTo(20, 0);

      // Mirrored, the same ring runs clockwise and bends only right.
      const mirrored = ellipse(vec(0, 0), 80, 40, 0).segments.map((q) =>
        q.kind === 'cubic' ? fitArcs(CubicOps.transform(q, fromScale(1, -1)), TOLERANCE) : null,
      );
      for (const fit of mirrored) expect(fit?.sharpestBend.left).toBe(0);
      for (const q of quarters) {
        if (q.kind === 'cubic') expect(fitArcs(q, TOLERANCE).sharpestBend.right).toBe(0);
      }
    });

    it('needs more arcs for a tighter tolerance', () => {
      const flap = cubic(vec(80, 60), vec(60, 85), vec(20, 85), vec(0, 60));

      expect(fitArcs(flap, TOLERANCE / 10).pieces.length).toBeGreaterThan(
        fitArcs(flap, TOLERANCE).pieces.length,
      );
    });
  });

  describe('degenerate input', () => {
    it('returns nothing for a cubic whose four points coincide', () => {
      const point = cubic(vec(3, 4), vec(3, 4), vec(3, 4), vec(3, 4));

      expect(fitArcs(point, TOLERANCE)).toEqual({
        pieces: [],
        sharpestBend: { left: 0, right: 0 },
      });
    });

    it('fits a cubic with collinear control points that doubles back on itself', () => {
      // It runs out to x = 10, turns back through a cusp, and ends at x = 5.
      const back = cubic(vec(0, 0), vec(20, 0), vec(-10, 0), vec(5, 0));
      const fit = fitArcs(back, TOLERANCE);

      expect(cubicToFit(back, fit)).toBeLessThanOrEqual(TOLERANCE);
      expect(fitToCubic(back, fit)).toBeLessThanOrEqual(TOLERANCE);
    });

    it('fits a closed loop, whose two ends are the same point', () => {
      const loop = cubic(vec(0, 0), vec(100, 100), vec(-100, 100), vec(0, 0));
      const fit = fitArcs(loop, TOLERANCE);

      expect(fit.pieces.length).toBeGreaterThan(1);
      expect(cubicToFit(loop, fit)).toBeLessThanOrEqual(TOLERANCE);
    });

    it('fits a cubic whose first two control points coincide (a retracted handle)', () => {
      const retracted = cubic(vec(0, 0), vec(0, 0), vec(40, 30), vec(100, 0));
      const fit = fitArcs(retracted, TOLERANCE);

      expect(cubicToFit(retracted, fit)).toBeLessThanOrEqual(TOLERANCE);
      expect(dist(start(fit.pieces[0]!.segment), retracted.p0)).toBeLessThanOrEqual(EPS_POINT);
    });

    it('regression: never makes an arc of no length where the junction lands on a cusp', () => {
      // fast-check found a zero-radius arc here, its own tangent reversed
      // against the one it carried: the biarc's junction fell on the end it
      // left from, and a centre was computed from a chord of no length.
      const needle = cubic(vec(0, 0), vec(0, -19), vec(0, 0), vec(-5e-324, -11));

      for (const { segment } of fitArcs(needle, TOLERANCE).pieces) {
        if (segment.kind === 'arc') expect(segment.radius).toBeGreaterThan(EPS_POINT);
      }
    });

    it('regression: finds the tip of a cusp between the parameters it samples', () => {
      // The curve slows to a stop at its tip, which fell between evenly spaced
      // samples: the fit was accepted 0.024 mm short of it until every local
      // peak of the samples was refined.
      const needle = cubic(vec(0, 0), vec(0, 30.11913978494624), vec(0, -1), vec(0, 0));

      expect(cubicToFit(needle, fitArcs(needle, TOLERANCE))).toBeLessThanOrEqual(TOLERANCE);
    });

    it('regression: holds the tolerance on a short cubic whose handles reach far past its ends', () => {
      // fast-check found both (#384): each fit was accepted, yet strayed past
      // the tolerance by up to a tenth of it.
      const outAndBack = cubic(
        vec(0, 0),
        vec(1623.5219209964405, 0),
        vec(-1398.2069702148713, 1),
        vec(0, -1),
      );
      const upAndDown = cubic(vec(0, -2), vec(0, 0), vec(0, -1929.313564286715), vec(-0.1, 0));

      for (const c of [outAndBack, upAndDown]) {
        const fit = fitArcs(c, TOLERANCE);
        expect(cubicToFit(c, fit)).toBeLessThanOrEqual(TOLERANCE);
        expect(fitToCubic(c, fit)).toBeLessThanOrEqual(TOLERANCE);
      }
    });

    it('refuses a tolerance that is not a positive, finite length', () => {
      expect(() => fitArcs(quarterCircle, 0)).toThrow(RangeError);
      expect(() => fitArcs(quarterCircle, -1)).toThrow(RangeError);
      expect(() => fitArcs(quarterCircle, Number.NaN)).toThrow(RangeError);
      expect(() => fitArcs(quarterCircle, Number.POSITIVE_INFINITY)).toThrow(RangeError);
    });
  });

  describe('properties', () => {
    it('lies within the tolerance of the cubic, both ways', () => {
      fc.assert(
        fc.property(arbCubicSegment, (c) => {
          const fit = fitArcs(c, TOLERANCE);

          expect(cubicToFit(c, fit)).toBeLessThanOrEqual(TOLERANCE);
          expect(fitToCubic(c, fit)).toBeLessThanOrEqual(TOLERANCE);
        }),
        HEAVY_RUNS,
      );
      // The same hundred cases every CI run (the seed is pinned). Under coverage
      // they took about 10 s on a desktop and past the package's 30 s on CI's
      // runner, whose speed varies run to run; skipping far samples in the
      // reference brought the desktop to about 3.7 s. The 120 s stays as
      // headroom for a slow runner, not because the work needs it.
    }, 120_000);

    it('runs end to end from the first control point to the last', () => {
      fc.assert(
        fc.property(arbCubicSegment, (c) => {
          const { pieces } = fitArcs(c, TOLERANCE);
          if (pieces.length === 0) return;

          expect(dist(start(pieces[0]!.segment), c.p0)).toBeLessThanOrEqual(EPS_POINT);
          expect(dist(end(pieces.at(-1)!.segment), c.p3)).toBeLessThanOrEqual(EPS_POINT);
          for (let i = 1; i < pieces.length; i++) {
            expect(
              dist(end(pieces[i - 1]!.segment), start(pieces[i]!.segment)),
            ).toBeLessThanOrEqual(EPS_POINT);
          }
        }),
        RUNS,
      );
    });

    it('is tangent-continuous: each piece leaves the way the one before arrived', () => {
      fc.assert(
        fc.property(arbCubicSegment, (c) => {
          const { pieces } = fitArcs(c, TOLERANCE);

          for (let i = 1; i < pieces.length; i++) {
            // Shared, not merely close: the offset of one piece must start
            // exactly where the offset of the one before it ends.
            expect(pieces[i]!.startTangent).toBe(pieces[i - 1]!.endTangent);
          }
          for (const { segment, startTangent, endTangent } of pieces) {
            expect(len(startTangent)).toBeCloseTo(1, 12);
            expect(len(endTangent)).toBeCloseTo(1, 12);
            // An arc's own tangent is the one it carries. A line's chord may
            // lean off it by less than the tolerance allows it to bulge.
            if (segment.kind === 'arc') {
              expect(dot(tangentAt(segment, 0), startTangent)).toBeCloseTo(1, 9);
              expect(dot(tangentAt(segment, 1), endTangent)).toBeCloseTo(1, 9);
            }
          }
        }),
        RUNS,
      );
    });

    it('starts and ends along the cubic', () => {
      fc.assert(
        fc.property(arbCubicSegment, (c) => {
          const { pieces } = fitArcs(c, TOLERANCE);
          if (pieces.length === 0) return;

          expect(pieces[0]!.startTangent).toEqual(tangentAt(c, 0));
          expect(pieces.at(-1)!.endTangent).toEqual(tangentAt(c, 1));
        }),
        RUNS,
      );
    });

    it('moves with the cubic under a rigid transform', () => {
      fc.assert(
        fc.property(arbCubicSegment, arbRigidTransform, (c, m) => {
          const moved = CubicOps.transform(c, m);
          const fit = fitArcs(moved, TOLERANCE);

          // Not the same arcs — the halving may round differently — but the
          // same curve, to the same tolerance.
          expect(cubicToFit(moved, fit)).toBeLessThanOrEqual(TOLERANCE);
        }),
        RUNS,
      );
    });

    it('is deterministic', () => {
      fc.assert(
        fc.property(arbCubicSegment, (c) => {
          expect(fitArcs(c, TOLERANCE)).toEqual(fitArcs(c, TOLERANCE));
        }),
        HEAVY_RUNS,
      );
    });
  });
});
