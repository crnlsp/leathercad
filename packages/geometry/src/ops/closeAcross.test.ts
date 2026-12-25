import { EPS_LENGTH, EPS_POINT, QUANTUM_MM, unwrap } from '@leathercad/core';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { arbClosedPath, arbRepeatedVertex, arbRigidTransform } from '../../test/arbitraries.js';
import * as MatOps from '../mat2x3.js';
import * as PathOps from '../path/index.js';
import { circle, rect, roundedRect, uniformRadii } from '../shapes.js';
import { add, dot, lerp, perp, rotate, scale, sub, vec, type Vec2 } from '../vec2.js';
import { closeAcross } from './closeAcross.js';
import { openAcross, type OpeningLine } from './openAcross.js';

const { apply, applyDirection } = MatOps;

function extentAlong(p: PathOps.Path, direction: Vec2): number {
  const turned = PathOps.transform(p, MatOps.fromRotation(-Math.atan2(direction.y, direction.x)));
  const box = PathOps.bbox(turned)!;
  return box.maxX - box.minX;
}

const pointAt = (p: PathOps.Path, s: number): Vec2 => PathOps.measure(p).pointAtDistance(s);

/** A strip as a gusset is drawn, turned and mirrored anyhow, and a band in its straight part. */
const arbCase = fc
  .record({
    length: fc.double({ min: 60, max: 900, noNaN: true }),
    width: fc.double({ min: 15, max: 120, noNaN: true }),
    radius: fc.constantFrom(0, 2, 6),
    /** Where the band starts, as a share of the straight part, and how much of the rest it is. */
    from: fc.double({ min: 0.01, max: 0.6, noNaN: true }),
    share: fc.double({ min: 0.001, max: 0.95, noNaN: true }),
    toRight: fc.boolean(),
    rigid: arbRigidTransform,
  })
  .map(({ length, width, radius, from, share, toRight, rigid }) => {
    const straight = length - 2 * radius;
    const start = straight * from;
    const distance = (straight - start) * share;
    // Measured from the end the band faces away from.
    const x = toRight ? radius + start : length - radius - start;
    return {
      distance,
      path: PathOps.transform(roundedRect(vec(0, 0), length, width, uniformRadii(radius)), rigid),
      at: {
        through: apply(rigid, vec(x, width / 3)),
        towards: applyDirection(rigid, vec(toRight ? 1 : -1, 0)),
      } satisfies OpeningLine,
    };
  });

describe('closeAcross', () => {
  it('takes out exactly the distance square to the line and nothing along it', () => {
    fc.assert(
      fc.property(arbCase, ({ path, at, distance }) => {
        const shut = unwrap(closeAcross(path, at, distance)).path;
        expect(PathOps.validate(shut)).toEqual([]);
        const lost = (way: Vec2) => extentAlong(path, way) - extentAlong(shut, way);
        expect(Math.abs(lost(at.towards) - distance)).toBeLessThanOrEqual(10 * EPS_LENGTH);
        expect(Math.abs(lost(perp(at.towards)))).toBeLessThanOrEqual(10 * EPS_LENGTH);
        expect(
          Math.abs(PathOps.length(path) - PathOps.length(shut) - 2 * distance),
        ).toBeLessThanOrEqual(10 * EPS_LENGTH);
        expect(shut.segments.map((s) => s.kind)).toEqual(path.segments.map((s) => s.kind));
      }),
      { numRuns: 1000 },
    );
  });

  it('undoes openAcross at the same line and distance, and is undone by it', () => {
    const near = (a: PathOps.Path, b: PathOps.Path) => {
      const [as, bs] = [PathOps.vertices(a), PathOps.vertices(b)];
      expect(as).toHaveLength(bs.length);
      for (const [i, point] of as.entries()) {
        expect(Math.hypot(point.x - bs[i]!.x, point.y - bs[i]!.y)).toBeLessThanOrEqual(
          10 * EPS_POINT,
        );
      }
    };
    fc.assert(
      fc.property(arbCase, ({ path, at, distance }) => {
        near(
          unwrap(closeAcross(unwrap(openAcross(path, at, distance)).path, at, distance)).path,
          path,
        );
        near(
          unwrap(openAcross(unwrap(closeAcross(path, at, distance)).path, at, distance)).path,
          path,
        );
      }),
      { numRuns: 1000 },
    );
  });

  it('moves every point past the band back by the distance, and none before it', () => {
    fc.assert(
      fc.property(arbCase, fc.double({ min: 0, max: 1, noNaN: true }), (c, along) => {
        const { path, at, distance } = c;
        const s = PathOps.length(path) * along;
        const before = pointAt(path, s);
        const height = dot(sub(before, at.through), at.towards);
        fc.pre(height < -QUANTUM_MM || height > distance + QUANTUM_MM);
        const shut = unwrap(closeAcross(path, at, distance));
        const passed = shut.partedAt.filter((parted) => parted < s).length;
        const after = pointAt(shut.path, s - passed * distance);
        const expected = height > 0 ? add(before, scale(at.towards, -distance)) : before;
        expect(Math.hypot(after.x - expected.x, after.y - expected.y)).toBeLessThanOrEqual(
          QUANTUM_MM,
        );
      }),
    );
  });

  it('closes or refuses any closed path by name, the same way each time', () => {
    fc.assert(
      fc.property(arbClosedPath, fc.double({ min: 0, max: 6.3, noNaN: true }), (path, turn) => {
        const a = PathOps.start(path)!;
        const b = pointAt(path, PathOps.length(path) / 2);
        const at = { through: lerp(a, b, 0.5), towards: rotate(vec(1, 0), turn) };
        const shut = closeAcross(path, at, 3);
        if (shut.ok) expect(PathOps.validate(shut.value.path)).toEqual([]);
        else {
          expect([
            'not-crossed',
            'curve-crossed',
            'crossed-again',
            'too-short',
            'not-square',
          ]).toContain(shut.error);
        }
        expect(closeAcross(path, at, 3)).toEqual(shut);
      }),
    );
  });

  it('takes a repeated vertex in its stride', () => {
    fc.assert(
      fc.property(arbRepeatedVertex, ({ points, repeated }) => {
        const box = PathOps.bbox(PathOps.polyline(points, true))!;
        const at = {
          through: vec((box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2),
          towards: vec(1, 0),
        };
        const [a, b] = [points, repeated].map((each) =>
          closeAcross(PathOps.polyline(each, true), at, 1),
        );
        expect(b!.ok).toBe(a!.ok);
      }),
    );
  });

  it('shortens a strip to the figures worked by hand', () => {
    const at = { through: vec(100, 0), towards: vec(1, 0) };
    const shut = unwrap(closeAcross(rect(vec(0, 0), 300, 40), at, 12));
    expect(shut.path).toEqual(rect(vec(0, 0), 288, 40));
    // Along the bottom from the left; along the top it is met from the right.
    expect(shut.partedAt).toEqual([100, 300 + 40 + 188]);
  });

  it('refuses by name what it cannot close', () => {
    const refusal = (path: PathOps.Path, x: number, distance = 10) => {
      const shut = closeAcross(path, { through: vec(x, 20), towards: vec(1, 0) }, distance);
      return shut.ok ? 'closed' : shut.error;
    };
    const strip = rect(vec(0, 0), 100, 40);
    expect(refusal(strip, 120)).toBe('not-crossed');
    expect(refusal(strip, 95)).toBe('too-short');
    // All of it, and exactly all of it.
    expect(refusal(strip, 0, 100)).toBe('too-short');
    expect(refusal(strip, 0, 99)).toBe('closed');
    expect(refusal(circle(vec(50, 20), 40), 45)).toBe('curve-crossed');
    const tapered = PathOps.polyline([vec(0, 0), vec(100, 5), vec(100, 35), vec(0, 40)], true);
    expect(refusal(tapered, 45)).toBe('not-square');
    // A corner in the middle of one long edge, inside the band.
    const kinked = PathOps.polyline(
      [vec(0, 0), vec(100, 0), vec(100, 40), vec(50, 40), vec(0, 40)],
      true,
    );
    expect(refusal(kinked, 45)).toBe('too-short');
    expect(refusal(kinked, 60)).toBe('closed');
    const u = PathOps.polyline(
      [
        vec(0, 0),
        vec(100, 0),
        vec(100, 10),
        vec(30, 10),
        vec(30, 30),
        vec(100, 30),
        vec(100, 40),
        vec(0, 40),
      ],
      true,
    );
    expect(refusal(u, 60)).toBe('crossed-again');
  });

  it('throws for a call that means nothing', () => {
    const box = rect(vec(0, 0), 100, 60);
    const at = { through: vec(50, 0), towards: vec(1, 0) };
    expect(() => closeAcross(PathOps.polyline([vec(0, 0), vec(9, 0)], false), at, 3)).toThrow(
      RangeError,
    );
    for (const distance of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => closeAcross(box, at, distance)).toThrow(RangeError);
    }
    expect(() => closeAcross(box, { ...at, towards: vec(0, 0) }, 3)).toThrow(RangeError);
  });
});
