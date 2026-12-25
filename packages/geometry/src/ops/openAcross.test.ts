import { EPS_LENGTH, EPS_POINT, QUANTUM_MM, unwrap } from '@leathercad/core';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { arbClosedPath, arbRepeatedVertex, arbRigidTransform } from '../../test/arbitraries.js';
import * as MatOps from '../mat2x3.js';
import * as PathOps from '../path/index.js';
import { circle, rect, roundedRect, uniformRadii } from '../shapes.js';
import { arc } from '../segment/index.js';
import { add, dot, lerp, perp, rotate, scale, sub, vec, type Vec2 } from '../vec2.js';
import { openAcross, type OpeningLine } from './openAcross.js';

const { apply, applyDirection } = MatOps;

/** How far a path reaches along a direction: the exact box of it turned upright. */
function extentAlong(p: PathOps.Path, direction: Vec2): number {
  const turned = PathOps.transform(p, MatOps.fromRotation(-Math.atan2(direction.y, direction.x)));
  const box = PathOps.bbox(turned)!;
  return box.maxX - box.minX;
}

const pointAt = (p: PathOps.Path, s: number): Vec2 => PathOps.measure(p).pointAtDistance(s);

/** Outlines a wallet has: square, rounded, notched, and one with slanted ends. */
const arbOutline = fc
  .record({
    width: fc.double({ min: 40, max: 400, noNaN: true }),
    height: fc.double({ min: 30, max: 200, noNaN: true }),
    radius: fc.constantFrom(0, 2, 6),
    slant: fc.constantFrom(0, 0, 5, -5),
  })
  .map(({ width, height, radius, slant }) =>
    slant === 0
      ? { width, height, path: roundedRect(vec(0, 0), width, height, uniformRadii(radius)) }
      : {
          width,
          height,
          path: PathOps.polyline(
            [vec(0, 0), vec(width, slant), vec(width, height - slant), vec(0, height)],
            true,
          ),
        },
  );

const arbCase = fc.record({
  outline: arbOutline,
  /** Where along the length, clear of the ends' corners. */
  position: fc.double({ min: 0.25, max: 0.75, noNaN: true }),
  /** How far the fold is off square, as far as it still crosses both long edges. */
  lean: fc.oneof(fc.constant(0), fc.double({ min: -0.2, max: 0.2, noNaN: true })),
  distance: fc.oneof(
    fc.constantFrom(QUANTUM_MM, 0.5, 3.1416, 15.1),
    fc.double({ min: 0.001, max: 60, noNaN: true }),
  ),
  toRight: fc.boolean(),
  rigid: arbRigidTransform,
});

function folded({
  outline,
  position,
  lean,
  toRight,
  rigid,
}: {
  outline: { width: number; height: number; path: PathOps.Path };
  position: number;
  lean: number;
  toRight: boolean;
  rigid: MatOps.Mat2x3;
}): { path: PathOps.Path; at: OpeningLine } {
  // The lean is held to what a tall, short piece leaves room for.
  const room = Math.min(1, (outline.width * 0.2) / (outline.height * 0.21));
  const towards = rotate(vec(toRight ? 1 : -1, 0), lean * room);
  return {
    path: PathOps.transform(outline.path, rigid),
    at: {
      through: apply(rigid, vec(outline.width * position, outline.height / 2)),
      towards: applyDirection(rigid, towards),
    },
  };
}

describe('openAcross', () => {
  it('is longer by exactly the distance square to the fold and no wider, at any position, angle and distance', () => {
    fc.assert(
      fc.property(arbCase, (c) => {
        const { path, at } = folded(c);
        const opened = unwrap(openAcross(path, at, c.distance)).path;
        expect(PathOps.validate(opened)).toEqual([]);
        expect(
          Math.abs(extentAlong(opened, at.towards) - extentAlong(path, at.towards) - c.distance),
        ).toBeLessThanOrEqual(EPS_LENGTH);
        expect(
          Math.abs(extentAlong(opened, perp(at.towards)) - extentAlong(path, perp(at.towards))),
        ).toBeLessThanOrEqual(EPS_LENGTH);
      }),
      { numRuns: 1000 },
    );
  });

  it('adds a strip as long as the fold and as wide as the distance, and nothing else', () => {
    fc.assert(
      fc.property(arbCase, (c) => {
        const { path, at } = folded(c);
        const opened = unwrap(openAcross(path, at, c.distance));
        // The chord the fold cuts, between where the outline was parted.
        const [from, to] = opened.partedAt.map((s) => pointAt(path, s));
        const chord = Math.abs(dot(sub(to!, from!), perp(at.towards)));
        const grown =
          Math.abs(PathOps.signedArea(opened.path)) - Math.abs(PathOps.signedArea(path));
        // To a quantum along the chord, which a straightened edge may move by.
        expect(Math.abs(grown - chord * c.distance)).toBeLessThanOrEqual(
          QUANTUM_MM * (extentAlong(opened.path, at.towards) + 1),
        );
      }),
    );
  });

  it('moves every point beyond the fold by the distance, and none before it', () => {
    fc.assert(
      fc.property(arbCase, fc.double({ min: 0, max: 1, noNaN: true }), (c, along) => {
        const { path, at } = folded(c);
        const opened = unwrap(openAcross(path, at, c.distance));
        const s = PathOps.length(path) * along;
        const passed = opened.partedAt.filter((parted) => parted < s).length;
        fc.pre(opened.partedAt.every((parted) => Math.abs(parted - s) > QUANTUM_MM));
        const before = pointAt(path, s);
        const beyond = dot(sub(before, at.through), at.towards) > 0;
        const expected = beyond ? add(before, scale(at.towards, c.distance)) : before;
        const after = pointAt(opened.path, s + passed * c.distance);
        expect(Math.hypot(after.x - expected.x, after.y - expected.y)).toBeLessThanOrEqual(
          2 * QUANTUM_MM,
        );
      }),
    );
  });

  it('opens a turned or mirrored outline as it opens the original, then turned or mirrored', () => {
    fc.assert(
      fc.property(arbCase, (c) => {
        const { path, at } = folded(c);
        const still = folded({ ...c, rigid: MatOps.IDENTITY });
        const opened = unwrap(openAcross(path, at, c.distance)).path;
        const moved = PathOps.transform(
          unwrap(openAcross(still.path, still.at, c.distance)).path,
          c.rigid,
        );
        expect(Math.abs(PathOps.length(opened) - PathOps.length(moved))).toBeLessThanOrEqual(
          QUANTUM_MM,
        );
      }),
    );
  });

  it('keeps an outline crossed square its edges, its start and its direction', () => {
    fc.assert(
      fc.property(arbCase, (c) => {
        fc.pre(
          c.outline.path.segments.every(
            (s) => s.kind !== 'line' || s.a.x === s.b.x || s.a.y === s.b.y,
          ),
        );
        const { path, at } = folded({ ...c, lean: 0 });
        const opened = unwrap(openAcross(path, at, c.distance)).path;
        expect(opened.segments.map((s) => s.kind)).toEqual(path.segments.map((s) => s.kind));
        expect(Math.sign(PathOps.signedArea(opened))).toBe(Math.sign(PathOps.signedArea(path)));
      }),
    );
  });

  it('opens or refuses any closed path by name, the same way each time', () => {
    fc.assert(
      fc.property(arbClosedPath, fc.double({ min: 0, max: 6.3, noNaN: true }), (path, turn) => {
        const a = PathOps.start(path)!;
        const b = pointAt(path, PathOps.length(path) / 2);
        const at = { through: lerp(a, b, 0.5), towards: rotate(vec(1, 0), turn) };
        const opened = openAcross(path, at, 3);
        if (opened.ok) expect(PathOps.validate(opened.value.path)).toEqual([]);
        else expect(['not-crossed', 'curve-crossed', 'crossed-again']).toContain(opened.error);
        expect(openAcross(path, at, 3)).toEqual(opened);
      }),
    );
  });

  it('opens a repeated vertex as it opens the outline without it', () => {
    fc.assert(
      fc.property(arbRepeatedVertex, ({ points, repeated }) => {
        const box = PathOps.bbox(PathOps.polyline(points, true))!;
        const at = {
          through: vec((box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2),
          towards: vec(1, 0),
        };
        const [a, b] = [points, repeated].map((each) =>
          openAcross(PathOps.polyline(each, true), at, 3),
        );
        expect(b!.ok).toBe(a!.ok);
        if (a!.ok && b!.ok) {
          expect(
            Math.abs(PathOps.length(a!.value.path) - PathOps.length(b!.value.path)),
          ).toBeLessThanOrEqual(4 * EPS_POINT);
        }
      }),
    );
  });

  it("opens a bifold's outer to the figures worked by hand", () => {
    const opened = unwrap(
      openAcross(rect(vec(0, 0), 200, 95), { through: vec(100, 0), towards: vec(1, 0) }, 3),
    );
    expect(opened.path).toEqual(rect(vec(0, 0), 203, 95));
    expect(opened.partedAt).toEqual([100, 395]);
  });

  it('parts a slanted edge into two with the straight strip between', () => {
    const wedge = PathOps.polyline([vec(0, 0), vec(100, 0), vec(100, 60), vec(0, 40)], true);
    const opened = unwrap(openAcross(wedge, { through: vec(50, 0), towards: vec(1, 0) }, 4));
    expect(PathOps.vertices(opened.path)).toEqual([
      vec(0, 0),
      vec(104, 0),
      vec(104, 60),
      vec(54, 50),
      vec(50, 50),
      vec(0, 40),
    ]);
  });

  it('opens where the path starts and closes, and still starts there', () => {
    const start = [vec(50, 0), vec(100, 0), vec(100, 40), vec(0, 40), vec(0, 0)];
    const at = { through: vec(50, 0), towards: vec(1, 0) };
    const opened = unwrap(openAcross(PathOps.polyline(start, true), at, 4));
    expect(opened.partedAt).toEqual([0, 140]);
    expect(PathOps.vertices(opened.path)).toEqual([
      vec(54, 0),
      vec(104, 0),
      vec(104, 40),
      vec(0, 40),
      vec(0, 0),
    ]);
  });

  it('opens at a corner, which stays with one side', () => {
    const kite = PathOps.polyline([vec(0, 20), vec(50, 0), vec(100, 20), vec(50, 40)], true);
    const opened = unwrap(openAcross(kite, { through: vec(50, 9), towards: vec(1, 0) }, 4));
    expect(PathOps.vertices(opened.path)).toEqual([
      vec(0, 20),
      vec(50, 0),
      vec(54, 0),
      vec(104, 20),
      vec(54, 40),
      vec(50, 40),
    ]);
  });

  it('refuses by name what it cannot open', () => {
    const box = rect(vec(0, 0), 100, 60);
    const open = (path: PathOps.Path, x: number) =>
      openAcross(path, { through: vec(x, 30), towards: vec(1, 0) }, 3);
    const refusal = (path: PathOps.Path, x: number) => {
      const opened = open(path, x);
      return opened.ok ? 'opened' : opened.error;
    };
    expect(refusal(box, 120)).toBe('not-crossed');
    expect(refusal(box, 100)).toBe('not-crossed');
    // A corner that touches the line is not a crossing.
    expect(refusal(PathOps.polyline([vec(0, 0), vec(50, 30), vec(0, 60)], true), 50)).toBe(
      'not-crossed',
    );
    expect(refusal(circle(vec(0, 30), 40), 10)).toBe('curve-crossed');
    // A U on its side: the line crosses both arms.
    const u = PathOps.polyline(
      [
        vec(0, 0),
        vec(100, 0),
        vec(100, 20),
        vec(30, 20),
        vec(30, 40),
        vec(100, 40),
        vec(100, 60),
        vec(0, 60),
      ],
      true,
    );
    expect(refusal(u, 60)).toBe('crossed-again');
    expect(refusal(u, 30)).toBe('not-crossed');
    expect(refusal(u, 20)).toBe('opened');
  });

  it('opens an outline whose curves are clear of the fold, though the fold is past their ends', () => {
    // A half-round end that starts exactly on the fold.
    const path = PathOps.closed([
      ...PathOps.polyline([vec(0, 0), vec(50, 0)], false).segments,
      arc(vec(50, 20), 20, -Math.PI / 2, Math.PI),
      ...PathOps.polyline([vec(50, 40), vec(0, 40), vec(0, 0)], false).segments,
    ]);
    const opened = unwrap(openAcross(path, { through: vec(50, 0), towards: vec(3, 0) }, 5));
    expect(opened.path.segments.map((s) => s.kind)).toEqual(['line', 'arc', 'line', 'line']);
    expect(PathOps.bbox(opened.path)).toMatchObject({ minX: 0, maxX: 75 });
  });

  it('throws for a call that means nothing', () => {
    const box = rect(vec(0, 0), 100, 60);
    const at = { through: vec(50, 0), towards: vec(1, 0) };
    const strip = PathOps.polyline([vec(0, 0), vec(9, 0)], false);
    expect(() => openAcross(strip, at, 3)).toThrow(RangeError);
    for (const distance of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => openAcross(box, at, distance)).toThrow(RangeError);
    }
    expect(() => openAcross(box, { ...at, through: vec(Number.NaN, 0) }, 3)).toThrow(RangeError);
    expect(() => openAcross(box, { ...at, towards: vec(0, 0) }, 3)).toThrow(RangeError);
  });
});
