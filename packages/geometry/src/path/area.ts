import { EPS_AREA, type Mm } from '@leathercad/core';

import * as Seg from '../segment/index.js';
import type { Vec2 } from '../vec2.js';
import { reverse, type Path } from './path.js';

/**
 * Signed area enclosed by the path, by Green's theorem: `A = ½∮(x dy − y dx)`.
 *
 * Positive is counter-clockwise, which with Y-up is the mathematical
 * convention and the one the winding rules assume.
 *
 * For an **open** path this is the area of the region closed by a straight
 * chord from the end back to the start — the same thing the shoelace formula
 * gives for an unclosed point list.
 *
 * Every term is exact. Nothing here flattens.
 */
export function signedArea(p: Path): Mm {
  let total = 0;
  for (const segment of p.segments) total += segmentArea(segment);
  return total / 2;
}

/**
 * The centre of area of the region the path encloses — its centroid, where a
 * cut-out of it would balance. Null when it encloses no area (within
 * `EPS_AREA`): an empty path, or one folded flat onto a line.
 *
 * By Green's theorem, as `signedArea` is: `Cx = ∮ x²/2 dy / A` and
 * `Cy = −∮ y²/2 dx / A`. Every term is exact — lines and arcs in closed form,
 * cubics by five-point Gauss-Legendre, exact for the degree-8 integrand — so
 * nothing flattens, and which way the path runs does not matter.
 *
 * An open path is closed by the chord from its end back to its start.
 */
export function centreOfArea(p: Path): Vec2 | null {
  let twiceArea = 0;
  let mx = 0;
  let my = 0;
  for (const segment of p.segments) {
    twiceArea += segmentArea(segment);
    const [x, y] = segmentMoments(segment);
    mx += x;
    my += y;
  }
  if (!p.closed && p.segments.length > 0) {
    // The chord back to the start closes it.
    const from = Seg.end(p.segments[p.segments.length - 1]!);
    const to = Seg.start(p.segments[0]!);
    twiceArea += from.x * to.y - from.y * to.x;
    const [x, y] = lineMoments(from, to);
    mx += x;
    my += y;
  }
  const a = twiceArea / 2;
  if (Math.abs(a) <= EPS_AREA) return null;
  return { x: mx / a, y: my / a };
}

/** One segment's `[∮ x²/2 dy, −∮ y²/2 dx]`. */
function segmentMoments(s: Seg.Segment): readonly [number, number] {
  switch (s.kind) {
    case 'line':
      return lineMoments(s.a, s.b);

    case 'arc': {
      // x = cx + r·cosθ, y = cy + r·sinθ: each integrand is a polynomial in
      // cosθ and sinθ, integrated term by term.
      const { centre: c, radius: r } = s;
      const x2dy = (t: number): number =>
        c.x * c.x * r * Math.sin(t) +
        2 * c.x * r * r * (t / 2 + Math.sin(2 * t) / 4) +
        r * r * r * (Math.sin(t) - Math.sin(t) ** 3 / 3);
      const y2dx = (t: number): number =>
        -(
          c.y * c.y * r * -Math.cos(t) +
          2 * c.y * r * r * (t / 2 - Math.sin(2 * t) / 4) +
          r * r * r * (-Math.cos(t) + Math.cos(t) ** 3 / 3)
        );
      const from = s.startAngle;
      const to = s.startAngle + s.sweepAngle;
      return [(x2dy(to) - x2dy(from)) / 2, -(y2dx(to) - y2dx(from)) / 2];
    }

    case 'cubic': {
      let x = 0;
      let y = 0;
      for (let i = 0; i < MOMENT_NODES.length; i++) {
        const t = MOMENT_NODES[i]!;
        const point = Seg.CubicOps.pointAt(s, t);
        const velocity = Seg.CubicOps.derivativeAt(s, t);
        x += MOMENT_WEIGHTS[i]! * point.x * point.x * velocity.y;
        y -= MOMENT_WEIGHTS[i]! * point.y * point.y * velocity.x;
      }
      return [x / 2, y / 2];
    }
  }
}

function lineMoments(a: Vec2, b: Vec2): readonly [number, number] {
  return [
    ((b.y - a.y) * (a.x * a.x + a.x * b.x + b.x * b.x)) / 6,
    (-(b.x - a.x) * (a.y * a.y + a.y * b.y + b.y * b.y)) / 6,
  ];
}

// Five-point Gauss-Legendre on [0, 1], exact to degree 9: x²·y' is degree 8
// for a cubic.
const MOMENT_NODES = [
  0.5 - Math.sqrt(5 + 2 * Math.sqrt(10 / 7)) / 6,
  0.5 - Math.sqrt(5 - 2 * Math.sqrt(10 / 7)) / 6,
  0.5,
  0.5 + Math.sqrt(5 - 2 * Math.sqrt(10 / 7)) / 6,
  0.5 + Math.sqrt(5 + 2 * Math.sqrt(10 / 7)) / 6,
] as const;
const MOMENT_WEIGHTS = [
  (322 - 13 * Math.sqrt(70)) / 1800,
  (322 + 13 * Math.sqrt(70)) / 1800,
  128 / 450,
  (322 + 13 * Math.sqrt(70)) / 1800,
  (322 - 13 * Math.sqrt(70)) / 1800,
] as const;

export function area(p: Path): Mm {
  return Math.abs(signedArea(p));
}

export type Orientation = 'ccw' | 'cw' | 'degenerate';

export function orientation(p: Path, eps: number = EPS_AREA): Orientation {
  const signed = signedArea(p);
  if (Math.abs(signed) <= eps) return 'degenerate';
  return signed > 0 ? 'ccw' : 'cw';
}

export function isCounterClockwise(p: Path): boolean {
  return signedArea(p) > 0;
}

/**
 * Returns the path wound the requested way, reversing it if needed.
 *
 * The domain layer normalises outer contours counter-clockwise and holes
 * clockwise, which is what lets "inward" and "outward" offsets have an
 * unambiguous meaning. A degenerate path is returned untouched — there is no
 * orientation to correct.
 */
export function withOrientation(p: Path, want: 'ccw' | 'cw'): Path {
  const current = orientation(p);
  if (current === 'degenerate' || current === want) return p;
  return reverse(p);
}

/** Contribution of one segment to `∮(x dy − y dx)`. */
function segmentArea(s: Seg.Segment): number {
  switch (s.kind) {
    case 'line':
      return s.a.x * s.b.y - s.a.y * s.b.x;

    case 'arc': {
      // Integrating in closed form: ∫(c.x·r·cosθ + c.y·r·sinθ + r²) dθ.
      const startAngle = s.startAngle;
      const endAngle = s.startAngle + s.sweepAngle;
      return (
        s.centre.x * s.radius * (Math.sin(endAngle) - Math.sin(startAngle)) -
        s.centre.y * s.radius * (Math.cos(endAngle) - Math.cos(startAngle)) +
        s.radius * s.radius * s.sweepAngle
      );
    }

    case 'cubic':
      return cubicArea(s);
  }
}

// Three-point Gauss-Legendre on [0, 1]. The integrand x·y' − y·x' is degree 5
// for a cubic, and n-point Gauss-Legendre is exact to degree 2n−1 = 5 — so
// this is not an approximation, it is the exact integral in three evaluations.
const GAUSS_OFFSET = Math.sqrt(3 / 5) / 2;
const GAUSS_NODES = [0.5 - GAUSS_OFFSET, 0.5, 0.5 + GAUSS_OFFSET] as const;
const GAUSS_WEIGHTS = [5 / 18, 8 / 18, 5 / 18] as const;

function cubicArea(s: Seg.CubicSegment): number {
  let total = 0;
  for (let i = 0; i < GAUSS_NODES.length; i++) {
    const t = GAUSS_NODES[i]!;
    const point = Seg.CubicOps.pointAt(s, t);
    const velocity = Seg.CubicOps.derivativeAt(s, t);
    total += GAUSS_WEIGHTS[i]! * (point.x * velocity.y - point.y * velocity.x);
  }
  return total;
}
