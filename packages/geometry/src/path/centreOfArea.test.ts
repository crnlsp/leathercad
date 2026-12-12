import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { arbRepeatedVertex, arbRigidTransform } from '../../test/arbitraries.js';
import { apply } from '../mat2x3.js';
import { circle, ellipse, rect, roundedRect } from '../shapes.js';
import { vec, type Vec2 } from '../vec2.js';
import { centreOfArea } from './area.js';
import { flattenPath } from './flatten.js';
import { bbox, path, polyline, reverse, toCubics, transform, type Path } from './path.js';

/** Closer than a millionth of the shape's own size: the shapes here span 1 to 1000 mm. */
function near(a: Vec2 | null, b: Vec2, size: number): boolean {
  if (a === null) return false;
  return Math.hypot(a.x - b.x, a.y - b.y) <= 1e-6 * Math.max(1, size);
}

function sizeOf(p: Path): number {
  const box = bbox(p)!;
  return Math.max(box.maxX - box.minX, box.maxY - box.minY, Math.abs(box.minX), Math.abs(box.minY));
}

/** The shoelace centroid of a polygon: the textbook answer the exact one must reach. */
function polygonCentroid(points: readonly Vec2[]): Vec2 {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const q = points[(i + 1) % points.length]!;
    const k = p.x * q.y - q.x * p.y;
    a += k;
    cx += (p.x + q.x) * k;
    cy += (p.y + q.y) * k;
  }
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

/** Shapes with arcs and cubics in them, where the polygon formula does not apply. */
const arbCurvedShape: fc.Arbitrary<Path> = fc
  .tuple(
    fc.double({ min: -500, max: 500, noNaN: true }),
    fc.double({ min: -500, max: 500, noNaN: true }),
    fc.double({ min: 1, max: 400, noNaN: true }),
    fc.double({ min: 1, max: 400, noNaN: true }),
    fc.double({ min: 0, max: 1, noNaN: true }),
    fc.constantFrom('rounded', 'ellipse', 'cubics'),
  )
  .map(([x, y, w, h, r, kind]) => {
    if (kind === 'ellipse') return ellipse(vec(x, y), w / 2, h / 2, r * Math.PI);
    const rounded = roundedRect(vec(x, y), w, h, (r * Math.min(w, h)) / 2);
    return kind === 'cubics' ? path(toCubics(rounded), true) : rounded;
  });

describe('centreOfArea', () => {
  it('is the middle of a rectangle', () => {
    expect(near(centreOfArea(rect(vec(10, 20), 100, 60)), vec(60, 50), 100)).toBe(true);
  });

  it('is the centre of a circle, whose seam is at its centre’s height', () => {
    expect(near(centreOfArea(circle(vec(-30, 7), 12)), vec(-30, 7), 30)).toBe(true);
  });

  it('is the middle of a rounded rectangle, made of arcs and lines', () => {
    const p = roundedRect(vec(0, 0), 80, 40, 15);
    expect(near(centreOfArea(p), vec(40, 20), 80)).toBe(true);
    expect(near(centreOfArea(path(toCubics(p), true)), vec(40, 20), 80)).toBe(true);
  });

  it('weighs an L by its area, not its corners', () => {
    // Two 10 × 10 squares, side by side, and one on top of the left: an L of three.
    const l = polyline(
      [vec(0, 0), vec(20, 0), vec(20, 10), vec(10, 10), vec(10, 20), vec(0, 20)],
      true,
    );
    expect(near(centreOfArea(l), vec(25 / 3, 25 / 3), 20)).toBe(true);
  });

  it('closes an open path by its chord, as the closed path would be', () => {
    fc.assert(
      fc.property(arbRepeatedVertex, ({ points }) => {
        const size = sizeOf(polyline(points, true));
        expect(
          near(centreOfArea(polyline(points, false)), centreOfArea(polyline(points, true))!, size),
        ).toBe(true);
      }),
    );
  });

  it('has none for a path that encloses nothing', () => {
    expect(centreOfArea({ segments: [], closed: true })).toBeNull();
    expect(centreOfArea(polyline([vec(0, 0), vec(10, 0), vec(20, 0)], true))).toBeNull();
  });

  it('is the polygon centroid, for any polygon, with sides of no length or without', () => {
    fc.assert(
      fc.property(arbRepeatedVertex, ({ points, repeated }) => {
        const expected = polygonCentroid(points);
        const size = sizeOf(polyline(points, true));
        expect(near(centreOfArea(polyline(points, true)), expected, size)).toBe(true);
        expect(near(centreOfArea(polyline(repeated, true)), expected, size)).toBe(true);
      }),
    );
  });

  it('does not depend on which way the path runs', () => {
    fc.assert(
      fc.property(arbCurvedShape, (p) => {
        expect(near(centreOfArea(reverse(p)), centreOfArea(p)!, sizeOf(p))).toBe(true);
      }),
    );
  });

  it('moves with the path under any rotation, mirror and translation', () => {
    fc.assert(
      fc.property(arbCurvedShape, arbRigidTransform, (p, m) => {
        const moved = transform(p, m);
        expect(near(centreOfArea(moved), apply(m, centreOfArea(p)!), sizeOf(moved))).toBe(true);
      }),
    );
  });

  it('is the centroid of the curve, not of its chords: a dense flattening converges on it', () => {
    fc.assert(
      fc.property(arbCurvedShape, (p) => {
        const flat = polygonCentroid(flattenPath(p, 1e-4));
        const exact = centreOfArea(p)!;
        // The flattening is within 1e-4 mm of the curve everywhere, so its
        // centroid is too, give or take the curve's own size.
        expect(Math.hypot(exact.x - flat.x, exact.y - flat.y)).toBeLessThan(1e-3);
      }),
      { numRuns: 30 },
    );
  });
});
