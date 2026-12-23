import { EPS_LENGTH, EPS_POINT } from '@leathercad/core';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  arbAngle,
  arbRepeatedVertex,
  arbRigidTransform,
  arbSegment,
  arbSweep,
  arbVec2,
} from '../../test/arbitraries.js';
import { polyline, transform as transformPath, unsafePath, type Path } from '../path/index.js';
import type { Rect } from '../rect.js';
import { arc, bbox, cubic, isDegenerate, line, pointAt, type Segment } from '../segment/index.js';
import { circle } from '../shapes.js';
import { EXPORT_TOLERANCE_MM } from '../tolerance.js';
import { cross, dist, sub, vec, type Vec2 } from '../vec2.js';

import {
  EVERY_PAIR_BELOW,
  intersectPaths,
  intersectSegments,
  selfIntersections,
  type Intersection,
} from './intersect.js';

const RUNS = { numRuns: 300 };
const QUARTER = Math.PI / 2;

describe('intersectSegments', () => {
  describe('line and line', () => {
    it('finds a crossing and reports both parameters', () => {
      const hits = intersectSegments(line(vec(0, 0), vec(10, 0)), line(vec(5, -5), vec(5, 5)));

      expect(hits).toHaveLength(1);
      expect(hits[0]!.point.x).toBeCloseTo(5, 9);
      expect(hits[0]!.point.y).toBeCloseTo(0, 9);
      expect(hits[0]!.tA).toBeCloseTo(0.5, 9);
      expect(hits[0]!.tB).toBeCloseTo(0.5, 9);
    });

    it('finds nothing when the crossing lies outside both spans', () => {
      expect(intersectSegments(line(vec(0, 0), vec(1, 0)), line(vec(5, -5), vec(5, 5)))).toEqual(
        [],
      );
    });

    it('finds nothing between parallel lines', () => {
      expect(intersectSegments(line(vec(0, 0), vec(10, 0)), line(vec(0, 1), vec(10, 1)))).toEqual(
        [],
      );
    });

    it('returns the overlap endpoints for collinear segments', () => {
      // Infinitely many intersections; the overlap is the honest answer.
      const hits = intersectSegments(line(vec(0, 0), vec(10, 0)), line(vec(4, 0), vec(20, 0)));

      expect(hits).toHaveLength(2);
      expect(hits.map((h) => h.point.x).sort((a, b) => a - b)).toEqual([4, 10]);
    });

    it('returns one point when collinear segments meet end to end', () => {
      const hits = intersectSegments(line(vec(0, 0), vec(10, 0)), line(vec(10, 0), vec(20, 0)));

      expect(hits).toHaveLength(1);
      expect(hits[0]!.point.x).toBeCloseTo(10, 9);
    });

    it('finds an exact endpoint touch', () => {
      const hits = intersectSegments(line(vec(0, 0), vec(10, 0)), line(vec(10, 0), vec(10, 10)));

      expect(hits).toHaveLength(1);
      expect(hits[0]!.tA).toBeCloseTo(1, 9);
      expect(hits[0]!.tB).toBeCloseTo(0, 9);
    });

    it('treats a pair within the angle epsilon of parallel as parallel', () => {
      // About 1e-9 radians apart — at EPS_ANGLE. The epsilon calls them
      // parallel, and since they also lie within EPS_POINT of the same line,
      // collinear: the answer is the two overlap endpoints rather than one
      // crossing. Which of the two it is remains a judgement the epsilon
      // makes rather than a fact, so the test exists to make changing that
      // epsilon a deliberate act with a visible consequence.
      const a = line(vec(-1, 0), vec(0, -1e-9));
      const b = line(vec(-100, 0), vec(0, 0));

      expect(intersectSegments(a, b)).toHaveLength(2);
    });

    it('regression: near-parallel segments of very different lengths agree either way round', () => {
      // fast-check shrank to this. The short segment lies within EPS_POINT of
      // the long one's line, but extrapolating the short one's slope across
      // the long one's 100 mm crosses the epsilon — so measuring from only one
      // side made the answer depend on argument order.
      const a = line(vec(0, -6.270522301690856e-9), vec(6.6900215979801265, 0));
      const b = line(vec(-99.99999999999987, 0), vec(0, 0));

      expect(intersectSegments(a, b)).toHaveLength(intersectSegments(b, a).length);
    });

    it('regression: collinear lines a nanometre apart touch either way round', () => {
      // fast-check shrank to this (Q1, LEATHERCAD_FC_SEED=-1607984333). The
      // ends are 1e-9 mm apart — well inside EPS_POINT, so they touch — but
      // the gap was measured in parameters against EPS_PARAM, where 1e-9 is
      // exactly the epsilon, and the last bit of |r|² decided the answer.
      const a = line(vec(1.0000000000000005e-9, 0), vec(1.0000000010000005, 0));
      const b = line(vec(0, 0), vec(-1.0000000000000002, 0));

      expect(intersectSegments(a, b)).toHaveLength(1);
      expect(intersectSegments(b, a)).toHaveLength(1);
    });

    it('measures the gap between collinear lines in millimetres, not parameters', () => {
      // 1e-8 mm is a gap of 1e-10 on a 100 mm line and 1e-7 on a 0.1 mm one:
      // either side of EPS_PARAM. In millimetres it is one point both times.
      for (const length of [0.1, 1, 100]) {
        const a = line(vec(0, 0), vec(length, 0));
        const b = line(vec(length + 1e-8, 0), vec(2 * length, 0));

        expect(intersectSegments(a, b)).toHaveLength(1);
      }
    });

    it('measures how far past an end a crossing may be in millimetres (Q25)', () => {
      // Two sides meeting at a right angle, stopped short of the corner. The
      // lines would cross 1.5e-7 mm past each end — more than EPS_POINT, so
      // they do not touch, however long they are. As a parameter, the slack
      // was 2e-7 mm on a 200 mm side and they did.
      for (const lengthMm of [1, 100, 200, 2000]) {
        const gap = 1.5e-7;
        const across = line(vec(-lengthMm, 0), vec(-gap, 0));
        const up = line(vec(0, gap), vec(0, lengthMm));
        expect(intersectSegments(across, up)).toEqual([]);

        // Within EPS_POINT they are one point, at every length.
        const near = 5e-8;
        const touching = intersectSegments(
          line(vec(-lengthMm, 0), vec(-near, 0)),
          line(vec(0, near), vec(0, lengthMm)),
        );
        expect(touching).toHaveLength(1);
      }
    });

    it('does not invent a crossing between near-parallel lines that miss', () => {
      // The determinant is tiny but the segments genuinely do not meet.
      const a = line(vec(0, 0), vec(1000, 0));
      const b = line(vec(0, 1), vec(1000, 1 + 1e-9));

      expect(intersectSegments(a, b)).toEqual([]);
    });
  });

  describe('line and arc', () => {
    it('finds both crossings of a chord', () => {
      // The full circle of radius 10, crossed by the x axis.
      const c = arc(vec(0, 0), 10, 0, Math.PI * 2);
      const hits = intersectSegments(line(vec(-20, 0), vec(20, 0)), c);

      expect(hits).toHaveLength(2);
      expect(hits.map((h) => h.point.x).sort((a, b) => a - b)).toEqual([-10, 10]);
    });

    it('finds one point where a line is tangent', () => {
      const c = arc(vec(0, 0), 10, 0, Math.PI * 2);
      const hits = intersectSegments(line(vec(-20, 10), vec(20, 10)), c);

      expect(hits).toHaveLength(1);
      expect(hits[0]!.point.y).toBeCloseTo(10, 6);
    });

    it('ignores a crossing outside the arc sweep', () => {
      // A quarter arc in the first quadrant cannot meet the negative x axis.
      const quarter = arc(vec(0, 0), 10, 0, QUARTER);
      expect(intersectSegments(line(vec(-20, 0), vec(-5, 0)), quarter)).toEqual([]);
    });

    it('finds nothing when the line misses the circle', () => {
      const c = arc(vec(0, 0), 10, 0, Math.PI * 2);
      expect(intersectSegments(line(vec(-20, 30), vec(20, 30)), c)).toEqual([]);
    });
  });

  describe('arc and arc', () => {
    it('finds two crossings of overlapping circles', () => {
      const a = arc(vec(0, 0), 10, 0, Math.PI * 2);
      const b = arc(vec(12, 0), 10, 0, Math.PI * 2);
      const hits = intersectSegments(a, b);

      expect(hits).toHaveLength(2);
      for (const h of hits) {
        expect(dist(h.point, vec(0, 0))).toBeCloseTo(10, 6);
        expect(dist(h.point, vec(12, 0))).toBeCloseTo(10, 6);
      }
    });

    it('finds one point for externally tangent circles', () => {
      const a = arc(vec(0, 0), 10, 0, Math.PI * 2);
      const b = arc(vec(20, 0), 10, 0, Math.PI * 2);
      const hits = intersectSegments(a, b);

      expect(hits).toHaveLength(1);
      expect(hits[0]!.point.x).toBeCloseTo(10, 6);
    });

    it('finds one point for internally tangent circles', () => {
      const a = arc(vec(0, 0), 10, 0, Math.PI * 2);
      const b = arc(vec(5, 0), 5, 0, Math.PI * 2);

      expect(intersectSegments(a, b)).toHaveLength(1);
    });

    it('finds nothing for separate circles', () => {
      const a = arc(vec(0, 0), 10, 0, Math.PI * 2);
      const b = arc(vec(50, 0), 10, 0, Math.PI * 2);

      expect(intersectSegments(a, b)).toEqual([]);
    });

    it('finds nothing for concentric circles of different radius', () => {
      const a = arc(vec(0, 0), 10, 0, Math.PI * 2);
      const b = arc(vec(0, 0), 4, 0, Math.PI * 2);

      expect(intersectSegments(a, b)).toEqual([]);
    });
  });

  describe('cubics', () => {
    it('refines a line and cubic crossing below the point epsilon', () => {
      // A symmetric hump peaking at (5, 7.5); the line y = 5 cuts it twice.
      const c = cubic(vec(0, 0), vec(0, 10), vec(10, 10), vec(10, 0));
      const hits = intersectSegments(line(vec(-5, 5), vec(15, 5)), c);

      expect(hits).toHaveLength(2);
      for (const h of hits) {
        // The refined point must sit on both curves, not merely near the
        // flattened polylines that located it.
        expect(dist(h.point, pointAt(c, h.tB))).toBeLessThan(EPS_POINT);
        expect(h.point.y).toBeCloseTo(5, 6);
      }
    });

    it('regression: a line grazing out of an ellipse crosses it, however long it is drawn (#424)', () => {
      // One side of an 80 × 40 mm ellipse turned 0.3 rad, met at about 7°. The
      // guess at where on the curve was 3 mm out, and Newton's first step from
      // there ran off the line's end, or did not, by the line's length alone.
      const side = cubic(
        vec(12.558710182634691, -0.7938887605068032),
        vec(24.361060892070903, -4.480458969993684),
        vec(42.47617663999441, -1.947089718997379),
        vec(57.429736784295514, 5.48125077683318),
      );
      const from = vec(24.292984566915397, -2.4554139045495242);
      const direction = vec(-0.9974087985253428, 0.07194225895975223);
      const missed = [10, 20, 40, 60, 66, 70, 80, 200].filter((length) => {
        const to = vec(from.x + direction.x * length, from.y + direction.y * length);
        const hits = intersectSegments(line(from, to), side);
        return !hits.some((h) => dist(h.point, vec(18.015570445166016, -2.002629296059804)) < 1e-6);
      });

      expect(missed).toEqual([]);
    });

    it('finds nothing when a cubic passes clear of a line', () => {
      const c = cubic(vec(0, 0), vec(0, 10), vec(10, 10), vec(10, 0));
      expect(intersectSegments(line(vec(-5, 50), vec(15, 50)), c)).toEqual([]);
    });
  });

  describe('properties', () => {
    const arbLine = fc
      .tuple(
        fc.double({ min: -100, max: 100, noNaN: true }),
        fc.double({ min: -100, max: 100, noNaN: true }),
        fc.double({ min: -100, max: 100, noNaN: true }),
        fc.double({ min: -100, max: 100, noNaN: true }),
      )
      .filter(([ax, ay, bx, by]) => Math.hypot(bx - ax, by - ay) > 1)
      .map(([ax, ay, bx, by]) => line(vec(ax, ay), vec(bx, by)));

    it('every reported point lies on both segments', () => {
      fc.assert(
        fc.property(arbLine, arbLine, (a, b) => {
          for (const h of intersectSegments(a, b)) {
            expect(dist(h.point, pointAt(a, h.tA))).toBeLessThan(1e-6);
            expect(dist(h.point, pointAt(b, h.tB))).toBeLessThan(1e-6);
          }
        }),
        RUNS,
      );
    });

    it('finds a line crossing a cubic where it was drawn through it, however long it is (#424)', () => {
      const length = fc.double({ min: 1, max: 500, noNaN: true });
      fc.assert(
        fc.property(
          fc.tuple(arbVec2, arbVec2, arbVec2, arbVec2),
          fc.double({ min: 0.02, max: 0.98, noNaN: true }),
          fc.double({ min: 0, max: Math.PI, noNaN: true }),
          length,
          length,
          ([p0, p1, p2, p3], t, angle, before, after) => {
            const curve = cubic(p0, p1, p2, p3);
            const at = pointAt(curve, t);
            const along = vec(Math.cos(angle), Math.sin(angle));
            const through = line(
              vec(at.x - along.x * before, at.y - along.y * before),
              vec(at.x + along.x * after, at.y + along.y * after),
            );

            // The curve really passes from one side to the other here: beside
            // the line it gets twice as far off as flattening may stray. A
            // sliver thinner than that is lost to the chords, and is not this.
            const sideReached = (step: number): number => {
              let side = 0;
              for (let u = t + step; u > 0 && u < 1; u += step) {
                const off = sub(pointAt(curve, u), at);
                const reach = off.x * along.x + off.y * along.y;
                if (reach < -before || reach > after) return 0;
                const now = cross(along, off);
                if (Math.sign(now) !== side && side !== 0) return 0;
                side = Math.sign(now);
                if (Math.abs(now) > 2 * EXPORT_TOLERANCE_MM) return side;
              }
              return 0;
            };
            fc.pre(sideReached(0.001) * sideReached(-0.001) < 0);

            const nearest = Math.min(
              ...intersectSegments(through, curve).map((h) => dist(h.point, at)),
            );
            expect(nearest).toBeLessThan(1e-5);
          },
        ),
        RUNS,
      );
    });

    it('is symmetric in its arguments', () => {
      fc.assert(
        fc.property(arbLine, arbLine, (a, b) => {
          const forward = intersectSegments(a, b);
          const backward = intersectSegments(b, a);

          expect(backward).toHaveLength(forward.length);
          for (const h of forward) {
            expect(backward.some((g) => dist(g.point, h.point) < 1e-6)).toBe(true);
          }
        }),
        RUNS,
      );
    });

    it('is symmetric for collinear lines whose ends nearly meet', () => {
      // The general arbitrary almost never lands two lines on one axis with
      // their ends a hair apart, which is where Q1 lived. This one does, with
      // gaps and overlaps spread across EPS_POINT and EPS_PARAM.
      const arbGap = fc.oneof(
        fc.double({ min: -1e-6, max: 1e-6, noNaN: true }),
        fc.constantFrom(0, 1e-9, -1e-9, 1e-7, -1e-7, EPS_POINT, -EPS_POINT),
      );
      const arbLength = fc.double({ min: 1e-3, max: 1000, noNaN: true });

      fc.assert(
        fc.property(
          arbLength,
          arbLength,
          arbGap,
          fc.boolean(),
          arbRigidTransform,
          (lengthA, lengthB, gap, flip, m) => {
            const a = polyline([vec(0, 0), vec(lengthA, 0)]);
            const b = polyline(
              flip
                ? [vec(lengthA + gap + lengthB, 0), vec(lengthA + gap, 0)]
                : [vec(lengthA + gap, 0), vec(lengthA + gap + lengthB, 0)],
            );
            const [sa] = transformPath(a, m).segments;
            const [sb] = transformPath(b, m).segments;

            const forward = intersectSegments(sa!, sb!);
            const backward = intersectSegments(sb!, sa!);

            expect(backward).toHaveLength(forward.length);
            for (const h of forward) {
              expect(backward.some((g) => dist(g.point, h.point) < 1e-6)).toBe(true);
            }
          },
        ),
        RUNS,
      );
    });

    it('keeps its count under a rigid transform', () => {
      fc.assert(
        fc.property(arbLine, arbLine, arbRigidTransform, (a, b, m) => {
          // Excluding pairs within a millionth of parallel. Whether two
          // segments 1e-9 radians apart are "parallel" is genuinely
          // undecidable in doubles: they either cross once or overlap
          // collinearly at two points, and a rigid transform perturbs the
          // last bit enough to change the answer. fast-check found exactly
          // that pair. docs/geometry.md §7 lists it as an edge case for the
          // same reason, and the example below pins the behaviour.
          const u = sub(a.b, a.a);
          const v = sub(b.b, b.a);
          const sine = cross(u, v) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y));
          fc.pre(Math.abs(sine) > 1e-6);

          const before = intersectSegments(a, b).length;
          const movedA = polyline([a.a, a.b]);
          const movedB = polyline([b.a, b.b]);

          expect(intersectPaths(transformPath(movedA, m), transformPath(movedB, m)).length).toBe(
            before,
          );
        }),
        RUNS,
      );
    });
  });
});

describe('intersectPaths', () => {
  it('finds where two rectangles overlap', () => {
    const a = polyline([vec(0, 0), vec(20, 0), vec(20, 20), vec(0, 20)], true);
    const b = polyline([vec(10, 10), vec(30, 10), vec(30, 30), vec(10, 30)], true);

    // The corner of b sits inside a, so their boundaries cross twice.
    expect(intersectPaths(a, b)).toHaveLength(2);
  });

  it('reports the segment index in the integer part of the parameter', () => {
    const a = polyline([vec(0, 0), vec(20, 0), vec(20, 20)]);
    const b = polyline([vec(15, -5), vec(15, 5)]);

    const hits = intersectPaths(a, b);
    expect(hits).toHaveLength(1);
    // Segment 0 of a, three quarters along it.
    expect(hits[0]!.tA).toBeCloseTo(0.75, 9);
  });

  it('finds nothing between disjoint paths', () => {
    const a = polyline([vec(0, 0), vec(10, 0)]);
    const b = polyline([vec(0, 50), vec(10, 50)]);

    expect(intersectPaths(a, b)).toEqual([]);
  });

  it('finds where a circle crosses a square', () => {
    const square = polyline([vec(-20, -20), vec(20, -20), vec(20, 20), vec(-20, 20)], true);
    // Radius 25 pokes through all four sides, twice each.
    expect(intersectPaths(circle(vec(0, 0), 25), square)).toHaveLength(8);
  });

  describe('broad phase (PERF-004)', () => {
    /**
     * What `intersectPaths` did before it had a broad phase, and the
     * specification it still meets: every pair of segments whose boxes overlap
     * to EPS_POINT, in the order of the first path's segments and then the
     * second's, the first crossing at a place kept.
     */
    function everyPairOfBoxes(a: Path, b: Path): Intersection[] {
      const out: Intersection[] = [];
      const near = (p: Rect, q: Rect): boolean =>
        p.minX <= q.maxX + EPS_POINT &&
        q.minX <= p.maxX + EPS_POINT &&
        p.minY <= q.maxY + EPS_POINT &&
        q.minY <= p.maxY + EPS_POINT;
      a.segments.forEach((sa, i) =>
        b.segments.forEach((sb, j) => {
          if (!near(bbox(sa), bbox(sb))) return;
          for (const hit of intersectSegments(sa, sb)) {
            if (out.some((h) => dist(h.point, hit.point) < EPS_POINT)) continue;
            out.push({ point: hit.point, tA: i + hit.tA, tB: j + hit.tB });
          }
        }),
      );
      return out;
    }

    /** Segments a few millimetres apart, so that boxes overlap often and crossings are many. */
    const arbNearCoord = fc.oneof(
      fc.integer({ min: -6, max: 6 }),
      fc.double({ min: -6, max: 6, noNaN: true }),
      fc.constantFrom(0, EPS_POINT, -EPS_POINT, 0.99 * EPS_POINT, 3 + EPS_POINT),
    );
    const arbNearVec = fc.record({ x: arbNearCoord, y: arbNearCoord });
    const arbNearSegment = fc.oneof(
      fc.tuple(arbNearVec, arbNearVec).map(([p, q]) => line(p, q)),
      fc
        .tuple(arbNearVec, fc.double({ min: 0.1, max: 6, noNaN: true }), arbAngle, arbSweep)
        .map(([c, r, start, sweep]) => arc(c, r, start, sweep)),
      fc
        .tuple(arbNearVec, arbNearVec, arbNearVec, arbNearVec)
        .map(([p0, p1, p2, p3]) => cubic(p0, p1, p2, p3)),
    );
    /**
     * Not joined up: the broad phase does not care, and a soup crosses more.
     * Six segments a side: the reference tests every pair as well, cubic
     * against cubic, and ten a side took this past CI's time limit under
     * coverage while finding nothing six do not.
     */
    const arbSoup = fc
      .array(fc.oneof({ weight: 3, arbitrary: arbNearSegment }, arbSegment), { maxLength: 6 })
      .map((segments) => unsafePath(segments));

    it('finds what testing every pair of overlapping boxes finds, in the same order', () => {
      fc.assert(
        fc.property(arbSoup, arbSoup, (a, b) => {
          expect(intersectPaths(a, b)).toEqual(everyPairOfBoxes(a, b));
        }),
        RUNS,
      );
    });

    it('agrees with every pair of boxes for a path against itself', () => {
      // Shorter: a cubic against itself overlaps along its whole flattening,
      // which is slow, not interesting.
      const arbShortSoup = fc
        .array(arbNearSegment, { maxLength: 6 })
        .map((segments) => unsafePath(segments));
      fc.assert(
        fc.property(arbShortSoup, (a) => {
          expect(intersectPaths(a, a)).toEqual(everyPairOfBoxes(a, a));
        }),
        RUNS,
      );
    });

    it('never leaves out two segments that pass through one point', () => {
      // Without a box at all: `sa` is drawn through a point of `sb`, among
      // segments of every kind, and whatever the two report is kept.
      fc.assert(
        fc.property(
          arbSoup,
          arbSoup,
          arbNearSegment,
          fc.double({ min: 0, max: 1, noNaN: true }),
          arbAngle,
          fc.tuple(
            fc.double({ min: 0.01, max: 8, noNaN: true }),
            fc.double({ min: 0, max: 8, noNaN: true }),
          ),
          (a, b, sb, t, angle, [before, after]) => {
            const p = pointAt(sb, t);
            const u = vec(Math.cos(angle), Math.sin(angle));
            const sa = line(
              vec(p.x - u.x * before, p.y - u.y * before),
              vec(p.x + u.x * after, p.y + u.y * after),
            );
            const found = intersectPaths(
              unsafePath([...a.segments, sa]),
              unsafePath([sb, ...b.segments]),
            );

            for (const hit of intersectSegments(sa, sb)) {
              expect(found.some((h) => dist(h.point, hit.point) < EPS_POINT)).toBe(true);
            }
          },
        ),
        RUNS,
      );
    });

    it('leaves out a touch across a gap a hair over EPS_POINT, as it always has', () => {
      // fast-check found it: `intersectSegments` calls these touching through
      // its own end tolerance, but their boxes are further apart than the one
      // EPS_POINT the box test allows. The broad phase keeps that rule rather
      // than change which crossings snapping offers; widening it is a separate
      // decision (PERF-004 notes).
      const a = polyline([vec(7, 5e-324), vec(0, 5e-324)]);
      const b = polyline([vec(0, -3), vec(0, -EPS_POINT)]);

      expect(intersectSegments(a.segments[0]!, b.segments[0]!)).toHaveLength(1);
      expect(intersectPaths(a, b)).toEqual([]);
    });

    it('keeps a touch across a gap just under EPS_POINT', () => {
      const a = polyline([vec(0, 0), vec(10, 0)]);
      const b = polyline([vec(10 + 0.5 * EPS_POINT, -5), vec(10 + 0.5 * EPS_POINT, 5)]);

      expect(intersectPaths(a, b)).toHaveLength(1);
    });

    it('finds nothing across a gap of a millimetre', () => {
      const a = polyline([vec(0, 0), vec(10, 0)]);
      const b = polyline([vec(11, -5), vec(11, 5)]);

      expect(intersectPaths(a, b)).toEqual([]);
    });

    it('pairs segments that start at the same x', () => {
      // Equal keys in the sweep's sort, both ways round.
      const a = polyline([vec(0, -5), vec(0, 5), vec(10, 5)]);
      const b = polyline([vec(0, 0), vec(10, 0), vec(10, 10)]);

      expect(intersectPaths(a, b)).toEqual(everyPairOfBoxes(a, b));
      expect(intersectPaths(b, a)).toEqual(everyPairOfBoxes(b, a));
    });

    it('keeps one crossing where two land closer than EPS_POINT, across a whole millimetre', () => {
      const a = polyline([vec(-5, 0), vec(5, 0)]);
      const b = unsafePath([
        line(vec(1 - 0.4 * EPS_POINT, -5), vec(1 - 0.4 * EPS_POINT, 5)),
        line(vec(1 + 0.4 * EPS_POINT, -5), vec(1 + 0.4 * EPS_POINT, 5)),
      ]);

      expect(intersectPaths(a, b)).toEqual(everyPairOfBoxes(a, b));
      expect(intersectPaths(a, b)).toHaveLength(1);
    });

    it('keeps both crossings exactly EPS_POINT apart', () => {
      const a = polyline([vec(-5, 0), vec(5, 0)]);
      const b = unsafePath([
        line(vec(0, -5), vec(0, 5)),
        line(vec(EPS_POINT, -5), vec(EPS_POINT, 5)),
      ]);

      expect(intersectPaths(a, b)).toHaveLength(2);
    });

    it('finds nothing against an empty path', () => {
      expect(intersectPaths(unsafePath([]), circle(vec(0, 0), 5))).toEqual([]);
      expect(intersectPaths(circle(vec(0, 0), 5), unsafePath([]))).toEqual([]);
    });

    // `line` refuses a coordinate that is not finite, so these are written out:
    // the sweep's sort must not be thrown by one that got in some other way.
    it('skips a segment with a NaN coordinate and keeps the rest', () => {
      const broken = unsafePath([
        { kind: 'line', a: vec(Number.NaN, 0), b: vec(10, 0) },
        line(vec(5, -5), vec(5, 5)),
      ]);
      const across = polyline([vec(0, 1), vec(10, 1)]);

      expect(intersectPaths(broken, across)).toEqual(everyPairOfBoxes(broken, across));
      expect(intersectPaths(broken, across)).toHaveLength(1);
    });

    it('pairs segments that reach to infinity', () => {
      const wide = unsafePath([
        { kind: 'line', a: vec(Number.NEGATIVE_INFINITY, 0), b: vec(10, 0) },
        { kind: 'line', a: vec(Number.NEGATIVE_INFINITY, 1), b: vec(10, 1) },
      ]);
      const across = polyline([vec(5, -5), vec(5, 5)]);

      expect(intersectPaths(wide, across)).toEqual(everyPairOfBoxes(wide, across));
    });

    it('reads each segment a bounded number of times, not once per pair', () => {
      // A work bound, not a timing: the guard against the nested loop coming
      // back. Every read of a segment by index is counted. An outline of 1,000
      // segments and its stitch line 3.5 mm inside, the audit's traced
      // workload, cost a million reads before; a segment here meets the few
      // of the other path near it.
      const ring = (radius: number): Path =>
        polyline(
          Array.from({ length: 1000 }, (_, i) => {
            const angle = (i / 1000) * Math.PI * 2;
            return vec(300 + radius * Math.cos(angle), 300 + radius * Math.sin(angle));
          }),
          true,
        );
      let reads = 0;
      const counted = (p: Path): Path =>
        unsafePath(
          new Proxy([...p.segments], {
            get(target, key, receiver) {
              if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
              return Reflect.get(target, key, receiver) as unknown;
            },
          }),
          p.closed,
        );

      intersectPaths(counted(ring(290)), counted(ring(286.5)));

      expect(reads).toBeLessThan(10 * 2000);
    });
  });
});

describe('selfIntersections', () => {
  it('finds the crossing of a figure eight', () => {
    const eight = polyline([vec(0, 0), vec(10, 10), vec(10, 0), vec(0, 10)], true);

    expect(selfIntersections(eight)).toHaveLength(1);
  });

  it('finds nothing on a simple polygon', () => {
    expect(selfIntersections(polyline([vec(0, 0), vec(10, 0), vec(10, 10)], true))).toEqual([]);
  });

  it('does not report the joins between consecutive segments', () => {
    // Adjacent segments always touch at their shared vertex. Reporting that
    // would make every path self-intersecting.
    expect(selfIntersections(polyline([vec(0, 0), vec(10, 0), vec(20, 5)]))).toEqual([]);
  });

  describe('a side of no length (QA4)', () => {
    it('regression: a repeated corner is not a crossing', () => {
      // QA4 F4: reported as one crossing at (100, 0), since the sides either
      // side of the repeat met there without being each other's neighbour.
      const repeated = polyline(
        [vec(0, 0), vec(100, 0), vec(100, 0), vec(100, 70), vec(0, 70)],
        true,
      );

      expect(selfIntersections(repeated)).toEqual([]);
    });

    it('regression: a repeated first corner is not a crossing, across the closing join', () => {
      const repeated = polyline([vec(0, 0), vec(0, 0), vec(60, 0), vec(60, 40), vec(0, 40)], true);

      expect(selfIntersections(repeated)).toEqual([]);
    });

    it('a repeated vertex anywhere in a simple polygon never makes it cross itself', () => {
      fc.assert(
        fc.property(arbRepeatedVertex, ({ repeated }) => {
          expect(selfIntersections(polyline(repeated, true))).toEqual([]);
        }),
        RUNS,
      );
    });

    it('still finds the crossing of a figure eight with a repeated corner', () => {
      const eight = polyline([vec(0, 0), vec(10, 10), vec(10, 10), vec(10, 0), vec(0, 10)], true);

      expect(selfIntersections(eight).map((hit) => hit.point)).toEqual([vec(5, 5)]);
    });

    it('a repeat in a path of many segments, which is swept, is not a crossing either', () => {
      const ring = Array.from({ length: 2 * EVERY_PAIR_BELOW }, (_, i) => {
        const angle = (i / (2 * EVERY_PAIR_BELOW)) * Math.PI * 2;
        return vec(100 * Math.cos(angle), 100 * Math.sin(angle));
      });
      const repeated = polyline([...ring.slice(0, 7), ring[6]!, ...ring.slice(7)], true);

      expect(selfIntersections(repeated)).toEqual([]);
    });
  });

  describe('broad phase (PERF-006)', () => {
    /**
     * What `selfIntersections` did before it had a broad phase, and the
     * specification it still meets: every pair of segments that are not
     * neighbours, in order, the first crossing at a place kept. Segments of no
     * length are left out, and their neighbours are each other's (QA4).
     */
    function everyPair(p: Path): Intersection[] {
      const out: Intersection[] = [];
      const kept = [...p.segments.keys()].filter((i) => !isDegenerate(p.segments[i]!));
      const n = kept.length;
      for (let a = 0; a < n; a++) {
        for (let b = a + 1; b < n; b++) {
          if (b <= a + 1 || (p.closed && a < 1 && b >= n - 1)) continue;
          const i = kept[a]!;
          const j = kept[b]!;
          for (const hit of intersectSegments(p.segments[i]!, p.segments[j]!)) {
            if (out.some((h) => dist(h.point, hit.point) < EPS_POINT)) continue;
            out.push({ point: hit.point, tA: i + hit.tA, tB: j + hit.tB });
          }
        }
      }
      return out;
    }

    /**
     * Enough segments of no length, at `at`, that the path is swept rather
     * than tested pair by pair. A line of no length touches nothing, and these
     * sit inside a box the path already has, so they change neither what it
     * crosses nor how far its boxes reach.
     */
    const padding = (at: Vec2): Segment[] =>
      // Written out: `line` refuses the NaN one test pads beside.
      Array.from({ length: EVERY_PAIR_BELOW }, () => ({ kind: 'line', a: at, b: at }));
    const padded = (p: Path): Path =>
      p.segments.length === 0
        ? p
        : unsafePath([...p.segments, ...padding(pointAt(p.segments[0]!, 0))], p.closed);

    /**
     * `a` and `b` apart in a path that is swept: the one pair of the two it
     * tests. The padding alone would make them neighbours, so a hair of a line
     * at `a`'s start keeps them apart; it is both their
     * neighbour, and is tested against neither.
     */
    const apart = (a: Segment, b: Segment): Path => {
      const from = pointAt(a, 0);
      const hair = line(from, vec(from.x + 2 * EPS_LENGTH, from.y));
      return unsafePath([a, hair, ...padding(from), b]);
    };

    /**
     * How far apart two segments are where `intersectSegments` may still call
     * them touching: on its tolerances, either side, and well clear of them.
     */
    const arbGap = fc.oneof(
      fc.constantFrom(
        0,
        5e-324,
        0.5 * EPS_POINT,
        EPS_POINT,
        1.000001 * EPS_POINT,
        2 * EPS_POINT,
        Math.sqrt(EPS_POINT),
        1e-5,
        1e-3,
        0.1,
      ),
      fc.double({ min: 0, max: 10 * EPS_POINT, noNaN: true }),
      fc.double({ min: 0, max: 4 * Math.sqrt(EPS_POINT), noNaN: true }),
    );
    /** Near the origin and as far out as a pattern goes, and further. */
    const arbOrigin = fc
      .tuple(
        fc.constantFrom(0, 1, 300, -2000, 1e4, -1e5),
        fc.double({ min: -1, max: 1, noNaN: true }),
      )
      .map(([far, k]) => vec(far, far * k));
    const arbUnit = arbAngle.map((angle) => vec(Math.cos(angle), Math.sin(angle)));
    const arbLength = fc.oneof(
      fc.constantFrom(2 * EPS_POINT, 1e-4, 0.01, 1, 3.85, 100, 2000, 1e4),
      fc.double({ min: 0.001, max: 50, noNaN: true }),
    );
    const arbNearRadius = fc.oneof(
      fc.constantFrom(0, EPS_POINT, 1e-4, 0.5, 3.5, 290, 1e4),
      fc.double({ min: 0.01, max: 50, noNaN: true }),
    );
    const at = (o: Vec2, u: Vec2, d: number): Vec2 => vec(o.x + u.x * d, o.y + u.y * d);

    /** One segment of each kind, near `o`. */
    const arbSegmentAt = (o: Vec2): fc.Arbitrary<Segment> =>
      fc.oneof(
        fc
          .tuple(arbUnit, arbLength, arbLength)
          .map(([u, back, on]) => line(at(o, u, -back), at(o, u, on))),
        fc
          .tuple(arbUnit, arbNearRadius, arbAngle, arbSweep)
          .map(([u, r, start, sweep]) => arc(at(o, u, r), r, start, sweep)),
        fc
          .tuple(arbUnit, arbLength, arbVec2, arbVec2)
          .map(([u, on, p1, p2]) =>
            cubic(
              o,
              vec(o.x + p1.x / 100, o.y + p1.y / 100),
              vec(o.x + p2.x / 100, o.y + p2.y / 100),
              at(o, u, on),
            ),
          ),
      );

    /**
     * Two segments that come within `gap` of each other near a point of the
     * first: a second line through it at any angle, nearly parallel or ending
     * there; an arc whose circle passes that close, tangent or crossing; a
     * cubic that starts there.
     */
    const arbNearPair: fc.Arbitrary<[Segment, Segment]> = arbOrigin
      .chain((o) =>
        fc.tuple(
          arbSegmentAt(o),
          fc.oneof(fc.constantFrom(0, 1), fc.double({ min: 0, max: 1, noNaN: true })),
          arbUnit,
          arbGap,
        ),
      )
      .chain(([a, t, n, gap]) => {
        const q = at(pointAt(a, t), n, gap);
        const chord = sub(pointAt(a, 1), pointAt(a, 0));
        const along = Math.atan2(chord.y, chord.x);
        const nearlyAlong = fc
          .double({ min: -1e-6, max: 1e-6, noNaN: true })
          .map((turn) => vec(Math.cos(along + turn), Math.sin(along + turn)));
        return fc.tuple(
          fc.constant(a),
          fc.oneof(
            // A line through q, at any angle or almost along `a`'s chord, or ending there.
            fc
              .tuple(fc.oneof(arbUnit, nearlyAlong), fc.oneof(fc.constant(0), arbLength), arbLength)
              .map(([u, back, on]) => line(at(q, u, -back), at(q, u, on))),
            // An arc whose circle passes through q, its sweep around q.
            fc
              .tuple(arbUnit, arbNearRadius, arbSweep)
              .map(([u, r, sweep]) =>
                arc(at(q, u, r), r, Math.atan2(-u.y, -u.x) - sweep / 2, sweep),
              ),
            // Any segment from q.
            arbSegmentAt(q),
          ),
        );
      });

    it('never leaves out a pair that intersectSegments calls touching, however near the miss', () => {
      fc.assert(
        fc.property(arbNearPair, ([a, b]) => {
          expect(selfIntersections(apart(a, b))).toEqual(everyPair(apart(a, b)));
        }),
        { numRuns: 1000 },
      );
    });

    it('finds what testing every pair finds, in the same order', () => {
      // Open and closed soups of every kind of segment, a near pair among them
      // wherever it falls: neighbours, first and last, or apart. Six segments
      // at most, since the reference tests every pair, cubic against cubic.
      const arbAny = fc.oneof(arbSegment, arbOrigin.chain(arbSegmentAt));
      const arbSoup = fc
        .tuple(
          arbNearPair,
          fc.array(arbAny, { maxLength: 2 }),
          fc.array(arbAny, { maxLength: 2 }),
          fc.boolean(),
        )
        .map(([[a, b], before, between, closed]) =>
          padded(unsafePath([...before, a, ...between, b], closed)),
        );
      fc.assert(
        fc.property(arbSoup, (p) => {
          expect(selfIntersections(p)).toEqual(everyPair(p));
        }),
        RUNS,
      );
    });

    it('agrees with every pair on a star that crosses itself everywhere', () => {
      // A {50/17} star: every edge crosses most of the others.
      const star = polyline(
        Array.from({ length: 50 }, (_, i) => {
          const angle = ((i * 17) / 50) * Math.PI * 2;
          return vec(300 + 290 * Math.cos(angle), 300 + 290 * Math.sin(angle));
        }),
        true,
      );

      expect(selfIntersections(star)).toEqual(everyPair(star));
      expect(selfIntersections(star).length).toBeGreaterThan(500);
    });

    it('keeps the touch across a gap a hair over EPS_POINT that a plain box test leaves out', () => {
      // `intersectPaths`' example (PERF-004): its box test drops this pair,
      // which `selfIntersections`, with no box test before, always reported.
      const a = line(vec(7, 5e-324), vec(0, 5e-324));
      const b = line(vec(0, -3), vec(0, -EPS_POINT));

      expect(selfIntersections(apart(a, b))).toHaveLength(1);
    });

    it('agrees with every pair on degenerate segments and paths', () => {
      const dot = vec(5, 5);
      const degenerate = [
        line(dot, dot),
        cubic(dot, dot, dot, dot),
        arc(dot, 0, 0, Math.PI),
        arc(dot, 3, 0, 0),
        arc(dot, 3, 0, Math.PI),
        arc(dot, 3, 0, 2 * Math.PI),
        line(vec(0, 5), vec(10, 5)),
      ];
      for (const segments of [[], [degenerate[0]!], ...degenerate.map((s) => [s, ...degenerate])]) {
        for (const closed of [false, true]) {
          for (const p of [unsafePath(segments, closed), padded(unsafePath(segments, closed))]) {
            expect(selfIntersections(p)).toEqual(everyPair(p));
          }
        }
      }
    });

    it('keeps one crossing where three segments cross at one point', () => {
      // Two diagonals and a horizontal through the origin, and the
      // horizontal's end on the right-hand side.
      const p = polyline([
        vec(-10, -10),
        vec(10, 10),
        vec(10, -10),
        vec(-10, 10),
        vec(-10, 0),
        vec(10, 0),
      ]);
      const swept = padded(p);

      expect(selfIntersections(swept)).toEqual(everyPair(swept));
      expect(selfIntersections(swept).map((h) => h.point)).toEqual([vec(0, 0), vec(10, 0)]);
    });

    it('keeps two small arcs touching at the foot between them, which neither reaches', () => {
      // Their circles cross 3e-4 mm either side of the line between their
      // centres, under √EPS_POINT, so `intersectSegments` reports the one
      // point between, on that line. Each arc is a sliver facing the other,
      // and stops 1.35e-4 mm short of it.
      const r = 4e-4;
      const along = Math.sqrt(r * r - 3e-4 * 3e-4);
      const a = arc(vec(0, 0), r, -1e-3, 2e-3);
      const b = arc(vec(2 * along, 0), r, Math.PI - 1e-3, 2e-3);

      expect(bbox(a).minX - bbox(b).maxX).toBeGreaterThan(2e-4);
      expect(intersectSegments(a, b)).toHaveLength(1);
      expect(selfIntersections(apart(a, b))).toEqual(everyPair(apart(a, b)));
    });

    it('keeps a crossing of two long lines a nanoradian from parallel, ten metres out', () => {
      const a = line(vec(1e4, 1e4), vec(2e4, 1e4));
      const b = line(vec(1.5e4 - 5000, 1e4 + 5000 * 2e-9), vec(1.5e4 + 5000, 1e4 - 5000 * 2e-9));

      expect(intersectSegments(a, b)).toHaveLength(1);
      expect(selfIntersections(apart(a, b))).toEqual(everyPair(apart(a, b)));
    });

    it('keeps where a line just touches an arc of almost no radius', () => {
      const a = line(vec(-2000, 1e-4), vec(2000, 1e-4));
      const b = arc(vec(0, 0), 1e-4 * (1 - 1e-12), 0, Math.PI);

      expect(selfIntersections(apart(a, b))).toEqual(everyPair(apart(a, b)));
    });

    // `line` refuses a coordinate that is not finite, so these are written out.
    it('tests a segment with a NaN or an infinity against every other, as before', () => {
      const wild = unsafePath([
        { kind: 'line', a: vec(Number.NaN, 0), b: vec(10, 0) },
        line(vec(5, -5), vec(5, 5)),
        line(vec(0, 1), vec(10, 1)),
        { kind: 'line', a: vec(Number.NEGATIVE_INFINITY, 2), b: vec(10, 2) },
        line(vec(6, -5), vec(6, 5)),
      ]);

      expect(selfIntersections(wild)).toEqual(everyPair(wild));
      expect(selfIntersections(padded(wild))).toEqual(everyPair(padded(wild)));
    });

    it('reads each segment a bounded number of times, not once per pair', () => {
      // A work bound, not a timing: the guard against testing every pair
      // coming back. An outline of 1,000 segments, the audit's traced workload,
      // read its segments 997,000 times, two for each pair tested; each now
      // meets the few near it, about 3,000 reads in all. The bound, ten reads
      // a segment, is a hundredth of the old count, so testing every pair
      // fails it however that loop is dressed up, as long as it hands each
      // pair to `intersectSegments`. It does not see a loop over boxes made
      // once: that costs no reads, and box tests are a small part of the old
      // cost.
      const ring = polyline(
        Array.from({ length: 1000 }, (_, i) => {
          const angle = (i / 1000) * Math.PI * 2;
          return vec(300 + 290 * Math.cos(angle), 300 + 290 * Math.sin(angle));
        }),
        true,
      );
      let reads = 0;
      const counted = unsafePath(
        new Proxy([...ring.segments], {
          get(target, key, receiver) {
            if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
            return Reflect.get(target, key, receiver) as unknown;
          },
        }),
        true,
      );

      expect(selfIntersections(counted)).toEqual([]);
      expect(reads).toBeLessThan(10 * 1000);
    });
  });
});
