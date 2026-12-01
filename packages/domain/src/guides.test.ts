import { EPS_ANGLE, EPS_POINT, approxEq } from '@leathercad/core';
import { dist } from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  guideCrossing,
  guidePlaceAxes,
  guideSides,
  guideThrough,
  parallelGuide,
  projectToGuide,
} from './guides.js';

const coordinate = fc.double({ min: -2000, max: 2000, noNaN: true });
const point = fc.record({ x: coordinate, y: coordinate });
const angle = fc.double({ min: -Math.PI, max: Math.PI, noNaN: true });

describe('construction guides', () => {
  it('projects to horizontal, vertical and diagonal lines', () => {
    expect(projectToGuide({ origin: { x: 3, y: 4 }, angleRad: 0 }, { x: 10, y: 12 })).toEqual({
      x: 10,
      y: 4,
    });
    expect(
      projectToGuide({ origin: { x: 3, y: 4 }, angleRad: Math.PI / 2 }, { x: 10, y: 12 }).x,
    ).toBeCloseTo(3);
    const diagonal = projectToGuide(
      { origin: { x: 0, y: 0 }, angleRad: Math.PI / 4 },
      { x: 10, y: 0 },
    );
    expect(diagonal.x).toBeCloseTo(5);
    expect(diagonal.y).toBeCloseTo(5);
  });

  it('is the perpendicular nearest point, and projecting twice changes nothing', () => {
    fc.assert(
      fc.property(point, point, angle, (origin, at, angleRad) => {
        const guide = { origin, angleRad };
        const result = projectToGuide(guide, at);
        const along =
          (at.x - result.x) * Math.cos(angleRad) + (at.y - result.y) * Math.sin(angleRad);
        expect(approxEq(along, 0, EPS_POINT)).toBe(true);
        const again = projectToGuide(guide, result);
        expect(approxEq(again.x, result.x)).toBe(true);
        expect(approxEq(again.y, result.y)).toBe(true);
      }),
    );
  });

  it('finds crossings, and treats parallel and nearly parallel guides as having none', () => {
    const horizontal = { origin: { x: 0, y: 4 }, angleRad: 0 };
    const crossing = guideCrossing(horizontal, { origin: { x: 3, y: 0 }, angleRad: Math.PI / 2 });
    expect(crossing?.x).toBeCloseTo(3);
    expect(crossing?.y).toBeCloseTo(4);
    expect(guideCrossing(horizontal, horizontal)).toBeNull();
    expect(guideCrossing(horizontal, { origin: { x: 0, y: 8 }, angleRad: 1e-12 })).toBeNull();
  });

  it('places a crossing on both guides, symmetrically, for any perpendicular pair', () => {
    fc.assert(
      fc.property(point, point, angle, (first, second, angleRad) => {
        const a = { origin: first, angleRad };
        const b = { origin: second, angleRad: angleRad + Math.PI / 2 };
        const crossing = guideCrossing(a, b);
        const reversed = guideCrossing(b, a);
        expect(crossing).not.toBeNull();
        if (crossing === null || reversed === null) return;
        for (const guide of [a, b]) {
          const projected = projectToGuide(guide, crossing);
          expect(approxEq(projected.x, crossing.x)).toBe(true);
          expect(approxEq(projected.y, crossing.y)).toBe(true);
        }
        expect(approxEq(crossing.x, reversed.x)).toBe(true);
        expect(approxEq(crossing.y, reversed.y)).toBe(true);
      }),
    );
  });

  it('runs a guide through two points, and through none when they coincide', () => {
    const along = guideThrough({ x: 0, y: 0 }, { x: 10, y: 10 });
    expect(along?.origin).toEqual({ x: 0, y: 0 });
    expect(along?.angleRad).toBeCloseTo(Math.PI / 4);
    expect(guideThrough({ x: 3, y: 4 }, { x: 3, y: 4 })).toBeNull();
  });

  it('passes through both of its points, for any two distinct points', () => {
    fc.assert(
      fc.property(point, point, (a, b) => {
        fc.pre(Math.hypot(b.x - a.x, b.y - a.y) > 1e-3);
        const guide = guideThrough(a, b);
        expect(guide).not.toBeNull();
        if (guide === null) return;
        for (const at of [a, b]) {
          const projected = projectToGuide(guide, at);
          expect(approxEq(projected.x, at.x, 1e-6)).toBe(true);
          expect(approxEq(projected.y, at.y, 1e-6)).toBe(true);
        }
      }),
    );
  });

  it('offers the sides a maker reads: above/below a horizontal guide, left/right a vertical one', () => {
    expect(guideSides({ origin: { x: 0, y: 0 }, angleRad: 0 })).toEqual(['above', 'below']);
    expect(guideSides({ origin: { x: 0, y: 0 }, angleRad: Math.PI / 2 })).toEqual([
      'left',
      'right',
    ]);
    expect(guideSides({ origin: { x: 0, y: 0 }, angleRad: Math.PI })).toEqual(['above', 'below']);
    const above = parallelGuide({ origin: { x: 5, y: 2 }, angleRad: Math.PI }, 'above', 15);
    expect(above?.origin.y).toBeCloseTo(17);
    expect(above?.angleRad).toBe(Math.PI);
    const right = parallelGuide({ origin: { x: 5, y: 2 }, angleRad: -Math.PI / 2 }, 'right', 3);
    expect(right?.origin.x).toBeCloseTo(8);
    expect(parallelGuide({ origin: { x: 0, y: 0 }, angleRad: 0 }, 'left', 3)).toBeNull();
  });

  it('puts a parallel guide exactly the distance away, on the side asked for', () => {
    const distance = fc.double({ min: 0, max: 500, noNaN: true });
    fc.assert(
      fc.property(point, angle, distance, fc.boolean(), (origin, angleRad, d, first) => {
        const guide = { origin, angleRad };
        const side = guideSides(guide)[first ? 0 : 1];
        const result = parallelGuide(guide, side, d);
        expect(result).not.toBeNull();
        if (result === null) return;
        expect(result.angleRad).toBe(angleRad);
        // The distance between the two lines is the distance asked for.
        expect(approxEq(dist(projectToGuide(guide, result.origin), result.origin), d, 1e-6)).toBe(
          true,
        );
        const towards = {
          above: { x: 0, y: 1 },
          below: { x: 0, y: -1 },
          left: { x: -1, y: 0 },
          right: { x: 1, y: 0 },
        }[side];
        const moved = { x: result.origin.x - origin.x, y: result.origin.y - origin.y };
        expect(moved.x * towards.x + moved.y * towards.y).toBeGreaterThanOrEqual(-1e-9);
      }),
    );
  });

  it('rejects a non-finite angle, origin or target before geometry is computed', () => {
    const guide = { origin: { x: 0, y: 0 }, angleRad: 0 };
    expect(() => projectToGuide({ ...guide, angleRad: NaN }, { x: 0, y: 0 })).toThrow(RangeError);
    expect(() =>
      projectToGuide({ ...guide, origin: { x: Infinity, y: 0 } }, { x: 0, y: 0 }),
    ).toThrow(RangeError);
    expect(() => projectToGuide(guide, { x: 0, y: NaN })).toThrow(RangeError);
  });
});

describe('which coordinates place a guide (U.24c, X8)', () => {
  const turns = fc.integer({ min: -4, max: 4 });

  it('a level guide is placed by its y alone, at any half turn', () => {
    fc.assert(
      fc.property(point, turns, (origin, k) => {
        expect(guidePlaceAxes({ origin, angleRad: k * Math.PI })).toEqual(['y']);
      }),
    );
  });

  it('an upright guide is placed by its x alone, at any half turn', () => {
    fc.assert(
      fc.property(point, turns, (origin, k) => {
        expect(guidePlaceAxes({ origin, angleRad: Math.PI / 2 + k * Math.PI })).toEqual(['x']);
      }),
    );
  });

  it('a diagonal guide needs both', () => {
    expect(guidePlaceAxes({ origin: { x: 0, y: 0 }, angleRad: Math.PI / 4 })).toEqual(['x', 'y']);
    expect(guidePlaceAxes({ origin: { x: 0, y: 0 }, angleRad: 1e-6 })).toEqual(['x', 'y']);
  });

  it('within EPS_ANGLE of level or upright counts as level or upright', () => {
    expect(guidePlaceAxes({ origin: { x: 0, y: 0 }, angleRad: 1e-10 })).toEqual(['y']);
    expect(guidePlaceAxes({ origin: { x: 0, y: 0 }, angleRad: Math.PI / 2 - 1e-10 })).toEqual([
      'x',
    ]);
  });

  it('moving the origin along a coordinate it does not name leaves the same line', () => {
    fc.assert(
      fc.property(point, angle, coordinate, (origin, angleRad, by) => {
        const guide = { origin, angleRad };
        const axes = guidePlaceAxes(guide);
        for (const axis of ['x', 'y'] as const) {
          if (axes.includes(axis)) continue;
          const moved = { ...origin, [axis]: origin[axis] + by };
          // Level and upright are within EPS_ANGLE, so the line is left by at
          // most |by|·EPS_ANGLE, not by nothing.
          expect(dist(projectToGuide(guide, moved), moved)).toBeLessThanOrEqual(
            Math.abs(by) * EPS_ANGLE + EPS_POINT,
          );
        }
      }),
    );
  });

  it('a guide level to within EPS_ANGLE, moved 2000 mm along x, stays within 2000·EPS_ANGLE of its line', () => {
    // fast-check's shrunk counterexample to a bound that ignored EPS_ANGLE.
    const guide = { origin: { x: 0, y: 0 }, angleRad: -5.000000000000009e-10 };
    expect(guidePlaceAxes(guide)).toEqual(['y']);
    const moved = { x: 1999.9999999999964, y: 0 };
    expect(dist(projectToGuide(guide, moved), moved)).toBeLessThanOrEqual(2000 * EPS_ANGLE);
  });

  it('moving it along a coordinate it names moves the line', () => {
    fc.assert(
      fc.property(
        point,
        angle,
        fc.double({ min: 1, max: 100, noNaN: true }),
        (origin, angleRad, by) => {
          const guide = { origin, angleRad };
          const axes = guidePlaceAxes(guide);
          // A guide a hair off level moves only a hair when its x does: a
          // diagonal one is taken far enough from level and upright to measure.
          fc.pre(
            axes.length === 1 ||
              (Math.abs(Math.sin(angleRad)) > 1e-6 && Math.abs(Math.cos(angleRad)) > 1e-6),
          );
          for (const axis of axes) {
            const moved = { ...origin, [axis]: origin[axis] + by };
            expect(dist(projectToGuide(guide, moved), moved)).toBeGreaterThan(EPS_POINT);
          }
        },
      ),
    );
  });

  it('refuses a guide that is not finite', () => {
    expect(() => guidePlaceAxes({ origin: { x: 0, y: 0 }, angleRad: Number.NaN })).toThrow(
      RangeError,
    );
  });
});
