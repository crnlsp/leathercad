import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  apply,
  composeAll,
  fromRotation,
  fromScale,
  fromTranslation,
  isSimilarity,
  type Mat2x3,
} from '../mat2x3.js';
import { isValid, path, polyline, transform, vertices, type Path } from '../path/index.js';
import { arc, line, tangentAt } from '../segment/index.js';
import { cross, dist, vec, type Vec2 } from '../vec2.js';

import {
  arcFromChord,
  roundPathVertex,
  sharpenPathArc,
  transformKeepingRoundings,
} from './editPath.js';

/** A 100 × 50 rectangle, anticlockwise from the origin. */
const box = polyline([vec(0, 0), vec(100, 0), vec(100, 50), vec(0, 50)], true);

const close = (a: Vec2, b: Vec2, eps = 1e-9): boolean => dist(a, b) < eps;

describe('roundPathVertex', () => {
  it('rounds a right-angled corner into a quarter circle tangent to both sides', () => {
    const edit = roundPathVertex(box, 1, 10)!;

    expect(edit.path.segments.map((s) => s.kind)).toEqual(['line', 'arc', 'line', 'line', 'line']);
    const [a, b] = [vertices(edit.path)[1]!, vertices(edit.path)[2]!];
    expect(close(a, vec(90, 0))).toBe(true);
    expect(close(b, vec(100, 10))).toBe(true);

    const rounding = edit.path.segments[1]!;
    expect(rounding.kind === 'arc' && rounding.radius).toBeCloseTo(10, 12);
    expect(rounding.kind === 'arc' && rounding.sweepAngle).toBeCloseTo(Math.PI / 2, 12);

    expect(edit.vertexMap).toEqual([0, null, 3, 4]);
    expect(edit.segmentMap).toEqual([0, 2, 3, 4]);
    expect(edit.reshaped).toEqual({ kind: 'rounded', fromVertex: 1, toSegment: 1 });
  });

  it('rounds the start of a closed path, putting the rounding last', () => {
    const edit = roundPathVertex(box, 0, 10)!;

    expect(isValid(edit.path)).toBe(true);
    expect(edit.path.segments.map((s) => s.kind)).toEqual(['line', 'line', 'line', 'line', 'arc']);
    expect(close(vertices(edit.path)[0]!, vec(10, 0))).toBe(true);
    expect(close(vertices(edit.path)[4]!, vec(0, 10))).toBe(true);
    expect(edit.vertexMap).toEqual([null, 1, 2, 3]);
    expect(edit.reshaped).toEqual({ kind: 'rounded', fromVertex: 0, toSegment: 4 });
  });

  it('refuses a rounding that does not fit, and anything that is not a corner of two straights', () => {
    // A 50 mm side has no room for the 60 mm a 60 mm rounding of a right angle takes.
    expect(roundPathVertex(box, 1, 60)).toBeNull();
    // Exactly the side's length would leave a side of nothing.
    expect(roundPathVertex(box, 1, 50)).toBeNull();
    expect(roundPathVertex(box, 1, 0)).toBeNull();
    expect(roundPathVertex(box, 1, -3)).toBeNull();
    expect(roundPathVertex(box, 7, 3)).toBeNull();

    // A point along a straight side is no corner.
    const five = polyline([vec(0, 0), vec(50, 0), vec(100, 0), vec(100, 50), vec(0, 50)], true);
    expect(roundPathVertex(five, 1, 3)).toBeNull();

    // An open path's ends have one side each.
    const run = polyline([vec(0, 0), vec(10, 0), vec(10, 10)]);
    expect(roundPathVertex(run, 0, 1)).toBeNull();
    expect(roundPathVertex(run, 1, 1)).not.toBeNull();

    // A corner beside an arc is left to a later curve editor.
    const d = path([line(vec(0, 20), vec(0, 0)), arc(vec(0, 10), 10, -Math.PI / 2, Math.PI)], true);
    expect(roundPathVertex(d, 0, 1)).toBeNull();

    expect(() => roundPathVertex(box, 1, Number.NaN)).toThrow(RangeError);
  });

  const arbPolygon: fc.Arbitrary<Path> = fc
    .array(
      fc.record({ x: fc.integer({ min: -60, max: 60 }), y: fc.integer({ min: -60, max: 60 }) }),
      {
        minLength: 3,
        maxLength: 7,
      },
    )
    .map((points) => polyline(points, true))
    .filter((p) => p.segments.every((s) => s.kind === 'line' && dist(s.a, s.b) > 2));

  const arbCase = arbPolygon.chain((p) =>
    fc.record({
      p: fc.constant(p),
      vertex: fc.integer({ min: 0, max: p.segments.length - 1 }),
      radius: fc.double({ min: 0.05, max: 20, noNaN: true }),
    }),
  );

  it('always leaves a valid path, the rounding tangent to both sides at the radius asked', () => {
    fc.assert(
      fc.property(arbCase, ({ p, vertex, radius }) => {
        const edit = roundPathVertex(p, vertex, radius);
        if (edit === null) return;

        expect(isValid(edit.path)).toBe(true);
        expect(edit.path.segments).toHaveLength(p.segments.length + 1);
        const at = edit.reshaped!.kind === 'rounded' ? edit.reshaped!.toSegment : -1;
        const rounding = edit.path.segments[at]!;
        expect(rounding.kind).toBe('arc');
        if (rounding.kind !== 'arc') return;
        expect(rounding.radius).toBeCloseTo(radius, 9);

        // Tangent where it meets each side: no corner left at either end.
        const n = edit.path.segments.length;
        const before = edit.path.segments[(at - 1 + n) % n]!;
        const after = edit.path.segments[(at + 1) % n]!;
        expect(Math.abs(cross(tangentAt(before, 1), tangentAt(rounding, 0)))).toBeLessThan(1e-9);
        expect(Math.abs(cross(tangentAt(rounding, 1), tangentAt(after, 0)))).toBeLessThan(1e-9);

        // Every other point stays exactly where it was.
        const old = vertices(p);
        const now = vertices(edit.path);
        for (const [i, j] of edit.vertexMap.entries()) {
          if (j !== null) expect(close(now[j]!, old[i]!)).toBe(true);
        }
      }),
    );
  });

  it('is undone by sharpening the rounding it made', () => {
    fc.assert(
      fc.property(arbCase, ({ p, vertex, radius }) => {
        const rounded = roundPathVertex(p, vertex, radius);
        if (rounded === null || rounded.reshaped?.kind !== 'rounded') return;

        const sharp = sharpenPathArc(rounded.path, rounded.reshaped.toSegment)!;
        expect(sharp).not.toBeNull();
        expect(sharp.reshaped?.kind).toBe('sharpened');

        // The same points, the corner back where it was — up to where the
        // path starts, which rounding its first point moves.
        const old = vertices(p);
        const now = vertices(sharp.path);
        expect(now).toHaveLength(old.length);
        for (const point of old) {
          expect(now.some((q) => close(q, point, 1e-7))).toBe(true);
        }
      }),
    );
  });
});

describe('sharpenPathArc', () => {
  it('turns a rounded corner back into the point where its sides meet', () => {
    const rounded = roundPathVertex(box, 2, 8)!.path;
    const edit = sharpenPathArc(rounded, 2)!;

    expect(vertices(edit.path)).toHaveLength(4);
    expect(close(vertices(edit.path)[2]!, vec(100, 50), 1e-9)).toBe(true);
    expect(edit.reshaped).toEqual({ kind: 'sharpened', fromSegment: 2, toVertex: 2 });
    expect(edit.segmentMap).toEqual([0, 1, null, 2, 3]);
  });

  it('refuses what is not a rounded corner between two straights', () => {
    expect(sharpenPathArc(box, 1)).toBeNull();
    expect(sharpenPathArc(box, 9)).toBeNull();
    // A stadium's ends are half circles between parallel sides: their sides
    // never meet, so there is no corner to go back to.
    const stadium = path(
      [
        line(vec(0, 0), vec(50, 0)),
        arc(vec(50, 10), 10, -Math.PI / 2, Math.PI),
        line(vec(50, 20), vec(0, 20)),
        arc(vec(0, 10), 10, Math.PI / 2, Math.PI),
      ],
      true,
    );
    expect(sharpenPathArc(stadium, 1)).toBeNull();
  });
});

describe('transformKeepingRoundings', () => {
  const corners = (p: Path, radii: readonly number[]): Path | null =>
    // From the last corner back, so the ones still to round keep their index.
    radii.reduceRight<Path | null>(
      (at, radius, i) => (at === null ? null : (roundPathVertex(at, i, radius)?.path ?? null)),
      p,
    );
  const kinds = (p: Path) => p.segments.map((s) => s.kind);

  /** Stretched by its own factor each way, after a turn, and anywhere. */
  const arbStretch: fc.Arbitrary<Mat2x3> = fc
    .record({
      angle: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
      x: fc.double({ min: 0.5, max: 3, noNaN: true }),
      y: fc.double({ min: 0.5, max: 3, noNaN: true }),
      over: fc.boolean(),
      dx: fc.double({ min: -200, max: 200, noNaN: true }),
    })
    .map(({ angle, x, y, over, dx }) =>
      composeAll(fromRotation(angle), fromScale(over ? -x : x, y), fromTranslation(vec(dx, 7))),
    );

  it('is the stretched outline with its corners rounded to the radii they had', () => {
    fc.assert(
      fc.property(
        arbStretch,
        fc.array(fc.double({ min: 0.5, max: 9, noNaN: true }), { minLength: 4, maxLength: 4 }),
        (m, radii) => {
          fc.pre(!isSimilarity(m));
          const expected = corners(transform(box, m), radii);
          fc.pre(expected !== null);
          const actual = transformKeepingRoundings(corners(box, radii)!, m).path;

          expect(kinds(actual)).toEqual(kinds(expected!));
          for (const [i, at] of vertices(actual).entries()) {
            expect(dist(at, vertices(expected!)[i]!)).toBeLessThan(1e-6);
          }
          for (const [i, s] of actual.segments.entries()) {
            const other = expected!.segments[i]!;
            if (s.kind !== 'arc' || other.kind !== 'arc') continue;
            expect(s.radius).toBeCloseTo(other.radius, 6);
            expect(s.sweepAngle).toBeCloseTo(other.sweepAngle, 6);
          }
          expect(isValid(actual)).toBe(true);
        },
      ),
    );
  });

  // A big enough arc becomes several curves when it is stretched, which once
  // threw here, or left everything after it numbered one short (1.8 QA).
  it('says where every point went, however many curves an arc became', () => {
    /** A strap: two square corners, a round end, and two corners of any radius beyond it. */
    const strap = (radius: number): Path =>
      roundPathVertex(
        roundPathVertex(
          path(
            [
              line(vec(0, 0), vec(300, 0)),
              arc(vec(300, 50), 50, -Math.PI / 2, Math.PI),
              line(vec(300, 100), vec(0, 100)),
              line(vec(0, 100), vec(-150, 50)),
              line(vec(-150, 50), vec(0, 0)),
            ],
            true,
          ),
          4,
          radius,
        )!.path,
        3,
        radius,
      )!.path;
    fc.assert(
      fc.property(arbStretch, fc.double({ min: 0.5, max: 45, noNaN: true }), (m, radius) => {
        fc.pre(!isSimilarity(m));
        const before = strap(radius);
        const { path: after, vertexMap, segmentMap } = transformKeepingRoundings(before, m);

        expect(isValid(after)).toBe(true);
        const [was, is] = [vertices(before), vertices(after)];
        const besideRounding = (i: number) =>
          [i, (i + was.length - 1) % was.length].some((j) => {
            const s = before.segments[j]!;
            return s.kind === 'arc' && s.sweepAngle < 3;
          });
        for (const [i, to] of vertexMap.entries()) {
          // The two ends of a rounding slide along its sides: it keeps its radius.
          if (!besideRounding(i)) expect(dist(is[to!]!, apply(m, was[i]!))).toBeLessThan(1e-6);
          expect(segmentMap[i]).toBe(to);
        }
        for (const [i, s] of before.segments.entries()) {
          const image = after.segments[segmentMap[i]!]!;
          if (s.kind === 'line') expect(image.kind).toBe('line');
          if (image.kind === 'arc') expect(image.radius).toBeCloseTo(radius, 6);
        }
      }),
    );
  });

  it('is the plain transform when the scale is even, roundings growing with it', () => {
    const rounded = corners(box, [4, 5, 6, 7])!;
    for (const m of [fromScale(2), fromRotation(0.7), fromScale(-1, 1)]) {
      expect(transformKeepingRoundings(rounded, m).path).toEqual(transform(rounded, m));
    }
  });

  it('stretches what is no rounding: a bulge, a round end, and a rounding with no room left', () => {
    const stretch = fromScale(1, 0.1);
    const bulge = path([
      line(vec(0, 0), vec(10, 0)),
      arcFromChord(vec(10, 0), vec(10, 10), 1)!,
      line(vec(10, 10), vec(0, 10)),
    ]);
    const roundEnd = path([
      line(vec(0, 0), vec(10, 0)),
      arc(vec(10, 5), 5, -Math.PI / 2, Math.PI),
      line(vec(10, 10), vec(0, 10)),
    ]);
    // 50 mm high goes to 5, with two 9 mm corners to fit on it.
    const crowded = corners(box, [9, 9, 9, 9])!;
    for (const p of [bulge, roundEnd, crowded, box]) {
      expect(transformKeepingRoundings(p, stretch).path).toEqual(transform(p, stretch));
    }
  });

  it("keeps an open run's rounding, and leaves its ends where the stretch sends them", () => {
    const run = roundPathVertex(polyline([vec(0, 0), vec(40, 0), vec(40, 30)]), 1, 8)!.path;
    const wide = transformKeepingRoundings(run, fromScale(2, 1)).path;
    expect(kinds(wide)).toEqual(['line', 'arc', 'line']);
    expect(vertices(wide).map(({ x, y }) => [x, y])).toEqual([
      [0, 0],
      [expect.closeTo(72, 9), expect.closeTo(0, 9)],
      [expect.closeTo(80, 9), expect.closeTo(8, 9)],
      [80, 30],
    ]);
  });
});
