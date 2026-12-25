import { EPS_LENGTH, approxEq } from '@leathercad/core';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  arbArcSegment,
  arbClosedPath,
  arbOpenPath,
  arbRigidTransform,
} from '../../test/arbitraries.js';
import * as MatOps from '../mat2x3.js';
import * as PathOps from '../path/index.js';
import { arc, cubic, line } from '../segment/index.js';
import { roundedRect, uniformRadii } from '../shapes.js';
import { vec } from '../vec2.js';
import { offsetPath } from './offset.js';
import { subPath } from './subPath.js';
import { turning } from './turning.js';

/** The bottom of a bag's panel: down one side, round two corners, up the other. */
const arbPanelRun = fc.record({
  width: fc.double({ min: 60, max: 400, noNaN: true }),
  height: fc.double({ min: 40, max: 300, noNaN: true }),
  radius: fc.double({ min: 8, max: 19, noNaN: true }),
  from: fc.double({ min: 0, max: 0.9, noNaN: true }),
  share: fc.double({ min: 0.1, max: 0.9, noNaN: true }),
  rigid: arbRigidTransform,
});

const flipped = (m: MatOps.Mat2x3): boolean => MatOps.determinant(m) < 0;

describe('turning', () => {
  it('is what a line set outside the path is longer by, for each millimetre it is set out', () => {
    fc.assert(
      fc.property(arbPanelRun, fc.double({ min: 0.1, max: 6, noNaN: true }), (c, out) => {
        const loop = PathOps.transform(
          roundedRect(vec(0, 0), c.width, c.height, uniformRadii(c.radius)),
          c.rigid,
        );
        const total = PathOps.length(loop);
        const from = total * c.from;
        const run = subPath(loop, from, from + (total - from) * c.share);
        const turned = turning(run)!.totalRad;
        // Outside is the right of a run round to the left, and the other way mirrored.
        const side = flipped(c.rigid) ? 1 : -1;
        const outer = offsetPath(run, side * out, { join: 'round' });
        const longer = PathOps.length(outer[0]!) - PathOps.length(run);
        expect(approxEq(longer, -side * turned * out, 100 * EPS_LENGTH)).toBe(true);
      }),
      { numRuns: 500 },
    );
  });

  it('does not change when the path is moved or turned, and changes sign when it is mirrored or reversed', () => {
    fc.assert(
      fc.property(
        fc.array(arbArcSegment, { minLength: 1, maxLength: 1 }),
        arbRigidTransform,
        (arcs, m) => {
          const path = PathOps.open(arcs);
          const { totalRad } = turning(path)!;
          const turned = turning(PathOps.transform(path, m))!.totalRad;
          expect(turned).toBeCloseTo(flipped(m) ? -totalRad : totalRad, 9);
          expect(turning(PathOps.reverse(path))!.totalRad).toBeCloseTo(-totalRad, 9);
        },
      ),
    );
  });

  it('is a whole turn round any rounded outline, a corner at a time', () => {
    fc.assert(
      fc.property(fc.constantFrom(0, 3, 12), fc.boolean(), (radius, reversed) => {
        const loop = roundedRect(vec(0, 0), 80, 50, uniformRadii(radius));
        const read = turning(reversed ? PathOps.reverse(loop) : loop)!;
        expect(read.totalRad).toBeCloseTo((reversed ? -2 : 2) * Math.PI, 12);
        expect(read.bends).toHaveLength(radius === 0 ? 0 : 4);
      }),
    );
  });

  it('reads any path of edges and arcs, and none with a cubic in it', () => {
    fc.assert(
      fc.property(fc.oneof(arbOpenPath, arbClosedPath), (path) => {
        const read = turning(path);
        const curved = path.segments.some((s) => s.kind === 'cubic');
        expect(read === null || Number.isFinite(read.totalRad)).toBe(true);
        if (!curved) expect(read).not.toBeNull();
        expect(turning(path)?.totalRad).toBe(read?.totalRad);
      }),
    );
    expect(turning(PathOps.open([cubic(vec(0, 0), vec(1, 1), vec(2, 1), vec(3, 0))]))).toBeNull();
  });

  it('says how far it has turned by each place along it', () => {
    const quarter = (10 * Math.PI) / 2;
    const path = PathOps.open([
      line(vec(0, 0), vec(20, 0)),
      arc(vec(20, 10), 10, -Math.PI / 2, Math.PI / 2),
      line(vec(30, 10), vec(30, 30)),
      line(vec(30, 30), vec(50, 30)),
    ]);
    const read = turning(path)!;
    expect(read.by(10)).toBe(0);
    expect(read.by(20 + quarter / 2)).toBeCloseTo(Math.PI / 4, 12);
    expect(read.by(20 + quarter + 5)).toBeCloseTo(Math.PI / 2, 12);
    // The square corner back to the right undoes it, from the corner on.
    expect(read.by(20 + quarter + 20)).toBeCloseTo(0, 12);
    expect(read.by(1000)).toBe(read.totalRad);
    expect(read.corners.map((c) => Math.round((c * 180) / Math.PI) + 0)).toEqual([0, 0, -90]);
    expect(read.bends).toEqual([{ radius: 10, left: true }]);
  });

  it('reads nothing of a path with nothing in it, and passes over a repeated point', () => {
    expect(turning(PathOps.open([]))!.totalRad).toBe(0);
    expect(turning(PathOps.open([]))!.by(3)).toBe(0);
    const path = PathOps.polyline([vec(0, 0), vec(9, 0), vec(9, 0), vec(9, 9)], false);
    expect(turning(path)!.corners).toHaveLength(1);
  });
});
