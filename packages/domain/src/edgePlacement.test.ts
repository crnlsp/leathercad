import {
  EPS_ANGLE,
  EPS_LENGTH,
  QUANTUM_MM,
  approxEq,
  approxZero,
  quantise,
  type Mm,
} from '@leathercad/core';
import {
  PathOps,
  Vec2Ops,
  circle,
  cubic,
  insertPathVertex,
  line,
  path,
  polyline,
  roundPathVertex,
  uniformRadii,
  type CornerRadii,
  type Path,
  type Vec2,
} from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { cornerDistances } from './anchors.js';
import { diagnose } from './diagnose.js';
import { measureFromEdge, placeFromEdge, type CutEdge, type FromEdge } from './edgePlacement.js';
import { evaluate, type ResolvedFeature } from './evaluate.js';
import type { CutContour, Feature, FoldLine, HardwareHole, Project } from './feature.js';
import { derivationRefusal, graphProblems } from './graph.js';
import { punchRadius } from './hardware.js';
import { punchedBy } from './material.js';
import { base, entryOf, insetStitch, project, rectOutline } from '../test/pieces.js';

/**
 * A place measured from an edge of a cut contour (9.24a, D10).
 *
 * A rectangle's edges are numbered as its corners are, from the corner each
 * starts at: 0 up the right side, 1 back along the top, 2 down the left, 3
 * along the bottom.
 */

// ——— Builders ————————————————————————————————————————————————————————————

const at = (x: number, y: number): Vec2 => ({ x, y });

const middle = (offsetMm: Mm = 0): FromEdge['along'] => ({ from: 'middle', offsetMm });
const fromSide = (side: 'before' | 'after', insetMm: Mm): FromEdge['along'] => ({
  from: 'side',
  side,
  insetMm,
});

const place = (edge: number, insetMm: Mm, along: FromEdge['along'] = middle()): FromEdge => ({
  type: 'from-edge',
  radiusMm: 2,
  edge,
  insetMm,
  along,
});

/** `hole-1`: a snap placed from an edge of `cut-1`. */
const placed = (op: FromEdge, sourceId = 'cut-1'): HardwareHole => ({
  ...base('hole-1', 'Snap'),
  kind: 'hardware-hole',
  hardwareType: 'snap',
  source: { kind: 'derived', sourceId, op },
});

interface RectSize {
  readonly width: number;
  readonly height: number;
  readonly radii?: CornerRadii;
  readonly rotation?: number;
  readonly origin?: Vec2;
  readonly role?: CutContour['role'];
}

const rectCut = (size: RectSize): CutContour => {
  const { width, height, radii = uniformRadii(0), rotation = 0, origin = at(0, 0) } = size;
  return {
    ...base('cut-1', 'Outline'),
    kind: 'cut-contour',
    role: size.role ?? 'outer',
    source: { kind: 'shape', shape: { type: 'rect', origin, width, height, radii, rotation } },
  };
};

/** A cut contour as evaluation resolves it. */
function cutEdge(feature: CutContour): CutEdge {
  const entry = entryOf(project(feature), feature.id);
  if (!entry.ok) throw new Error(entry.problem.code);
  return { path: entry.path, anchors: entry.anchors, role: feature.role };
}

/** A path as a cut contour: `anchorsOf` reads a drawn path's corners the same way. */
const drawn = (outline: Path, role: CutContour['role'] = 'outer'): CutEdge => ({
  path: outline,
  anchors: cornerDistances(outline),
  role,
});

function centreOf(entry: ResolvedFeature): Vec2 {
  if (!entry.ok) throw new Error(entry.problem.code);
  const [hole] = punchedBy(entry);
  if (hole === undefined) throw new Error('punches nothing');
  return hole.centre;
}

const holeAt = (of: Project): Vec2 => centreOf(entryOf(of, 'hole-1'));

function expectAt(found: unknown, x: number, y: number): void {
  expect(found).toEqual({ x: expect.closeTo(x, 9), y: expect.closeTo(y, 9) });
}

// ——— What a maker is promised ————————————————————————————————————————————

describe('a hole placed from an edge', () => {
  it('a snap 12 mm in stays 12 mm in', () => {
    const flap = (width: number) => project(rectOutline(width, 60), placed(place(0, 12)));
    expectAt(holeAt(flap(100)), 88, 30);
    expectAt(holeAt(flap(140)), 128, 30);
  });

  it('is punched at its own size, by its own radius', () => {
    const entry = entryOf(project(rectOutline(100, 60), placed(place(0, 12))), 'hole-1');
    expect(entry.ok && punchedBy(entry)).toEqual([{ centre: at(88, 30), radiusMm: 2 }]);
    expect(entry.ok && entry.role).toBe('hardware');
    expect(punchRadius(placed(place(0, 12)))).toBe(2);
    // A hole has no corners of its own to run between.
    expect(entry.ok && entry.anchors).toEqual([]);
  });

  it('is measured from the middle of its side, the way the outline runs', () => {
    const outline = cutEdge(rectOutline(100, 60));
    expectAt(placeFromEdge(outline, place(0, 12, middle(5))), 88, 35);
    expectAt(placeFromEdge(outline, place(1, 12, middle(5))), 45, 48);
    expectAt(placeFromEdge(outline, place(2, 12, middle(5))), 12, 25);
    expectAt(placeFromEdge(outline, place(3, 12, middle(5))), 55, 12);
  });

  it('is measured from the edge at either end of its side, however that corner is rounded', () => {
    const radii = { bottomLeft: 0, bottomRight: 25, topRight: 12, topLeft: 3 };
    for (const outline of [rectOutline(100, 60), rectCut({ width: 100, height: 60, radii })]) {
      const top = cutEdge(outline);
      expectAt(placeFromEdge(top, place(1, 10, fromSide('before', 20))), 80, 50);
      expectAt(placeFromEdge(top, place(1, 10, fromSide('after', 20))), 20, 50);
    }
  });

  it('is measured past a rounding hardly there, or too small to be one', () => {
    // Shrunk by fast-check: the smallest radius a file can hold, and one whose
    // arc is just as long as the shortest length told from none.
    for (const radius of [Number.MIN_VALUE, (2 * EPS_LENGTH) / Math.PI, EPS_LENGTH]) {
      const radii = { ...uniformRadii(0), topRight: radius };
      const contour = cutEdge(rectCut({ width: 100, height: 60, radii }));
      for (const [op, x, y] of [
        [place(0, 12), 88, 30],
        [place(1, 12, fromSide('before', 20)), 80, 48],
      ] as const) {
        const found = placeFromEdge(contour, op);
        if (typeof found === 'string') throw new Error(`${found} at ${String(radius)}`);
        expect(Vec2Ops.dist(found, at(x, y))).toBeLessThan(EPS_LENGTH);
      }
    }
  });

  it('goes into the leather: away from a cut-out, not into the hole', () => {
    const slot = cutEdge(rectCut({ width: 40, height: 10, origin: at(30, 20), role: 'inner' }));
    expectAt(placeFromEdge(slot, place(1, 8)), 50, 38);
    expectAt(placeFromEdge(slot, place(3, 8)), 50, 12);
    // Into the leather from both edges: past the slot's corner.
    expectAt(placeFromEdge(slot, place(1, 8, fromSide('before', 6))), 76, 38);
  });

  it('is on the same side of an outline drawn the other way round', () => {
    const clockwise = drawn(polyline([at(0, 0), at(0, 60), at(100, 60), at(100, 0)], true));
    // The corner at the start is the last: 0 is (0, 60), so edge 0 is the top.
    expectAt(placeFromEdge(clockwise, place(0, 12, middle(5))), 55, 48);
    expectAt(placeFromEdge(clockwise, place(3, 12)), 12, 30);
  });

  it('is measured square to each edge where two do not meet square', () => {
    const slanted = polyline([at(0, 0), at(100, 0), at(60, 80), at(0, 80)], true);
    const found = placeFromEdge(drawn(slanted), place(0, 10, fromSide('before', 15)));
    if (typeof found === 'string') throw new Error(found);
    expect(Vec2Ops.distToLine(found, at(100, 0), at(60, 80))).toBeCloseTo(10, 9);
    expect(found.y).toBeCloseTo(15, 9);
  });

  it('keeps to its side past a point added on it, which is no corner', () => {
    const square = polyline([at(0, 0), at(100, 0), at(100, 60), at(0, 60)], true);
    const added = insertPathVertex(square, 1, 0.3)!.path;
    expectAt(placeFromEdge(drawn(added), place(0, 12, middle(5))), 88, 35);
  });

  it('moves with the side a fold’s allowance moves out, and with its middle', () => {
    const fold: FoldLine = {
      ...base('fold', 'Fold'),
      kind: 'fold-line',
      direction: 'valley',
      source: { kind: 'path', path: polyline([at(40, 0), at(40, 60)], false) },
      nesting: { layer: 'outer', otherPartId: 'lining', betweenMm: 0 },
    };
    const opened = { ...rectOutline(100, 60, 6), foldAllowance: { foldId: 'fold', side: 'right' } };
    const wallet = (...holes: Feature[]): Project => {
      const one = project(opened as CutContour, fold, ...holes);
      const [part] = one.parts;
      const lining = { id: 'lining', name: 'Lining', quantity: 1, features: [] };
      return {
        ...one,
        parts: [
          { ...part!, leatherThicknessMm: 1.2 },
          { ...lining, leatherThicknessMm: 1 },
        ],
      };
    };
    const cut = entryOf(wallet(), 'cut-1');
    if (!cut.ok || cut.opened === undefined) throw new Error('not opened');
    const { allowanceMm } = cut.opened;
    expect(allowanceMm).toBeGreaterThan(1);
    // The strip lies in the top edge, and is part of it.
    expectAt(holeAt(wallet(placed(place(0, 12)))), 88 + allowanceMm, 30);
    expectAt(holeAt(wallet(placed(place(1, 12)))), 50 + allowanceMm / 2, 48);
    expectAt(holeAt(wallet(placed(place(2, 12)))), 12, 30);
  });

  it('follows a mirrored outline, in from the same edge', () => {
    const mirrored: CutContour = {
      ...base('cut-2', 'Outline mirrored'),
      kind: 'cut-contour',
      role: 'outer',
      source: {
        kind: 'derived',
        sourceId: 'cut-1',
        op: {
          type: 'mirror',
          axis: { kind: 'line', origin: at(0, 0), angleRad: Math.PI / 2 },
          glideMm: 0,
        },
      },
    };
    const two = project(rectOutline(100, 60), mirrored, placed(place(0, 12, middle(5)), 'cut-2'));
    expectAt(holeAt(two), -88, 35);
  });
});

it('is judged as a free hole at the same place is, whatever it hits', () => {
  const free = (centre: Vec2): Feature => ({
    ...placed(place(0, 0)),
    source: { kind: 'shape', shape: { type: 'circle', centre, radius: 2 } },
  });
  const flap = (hole: Feature) => diagnose(project(rectOutline(100, 60), insetStitch(8), hole));
  // Clear, too near the edge, off it, and over the stitching.
  const found = [20, 3, -5, 8].map((insetMm) => {
    const hole = placed(place(0, insetMm));
    const said = flap(hole);
    expect(said).toEqual(flap(free(holeAt(project(rectOutline(100, 60), hole)))));
    return said.map(({ problem }) => problem.code);
  });
  expect(found).toEqual([
    [],
    ['HOLE_TOO_CLOSE_TO_EDGE'],
    ['OUTSIDE_PART'],
    ['HARDWARE_OVER_STITCHING'],
  ]);
});

it('is measured from an outline grown from its stitching, whose corners that made round', () => {
  const stitching: Feature = {
    ...base('seam', 'Stitch line'),
    kind: 'stitch-line',
    source: { ...rectOutline(100, 60).source },
  };
  const grown: CutContour = {
    ...base('cut-1', 'Outline'),
    kind: 'cut-contour',
    role: 'outer',
    source: {
      kind: 'derived',
      sourceId: 'seam',
      op: { type: 'offset', distanceMm: 4, side: 'outward', run: { kind: 'whole' } },
    },
  };
  const holes = (op: FromEdge) => holeAt(project(stitching, grown, placed(op)));
  expectAt(holes(place(0, 12, middle(5))), 92, 35);
  expectAt(holes(place(1, 12, fromSide('after', 20))), 16, 52);
});

// ——— What it may follow —————————————————————————————————————————————————

describe('the from-edge row of the derivation table (§4.2)', () => {
  const stitching: Feature = {
    ...base('stitch-1', 'Stitch line'),
    kind: 'stitch-line',
    source: { ...rectOutline(100, 60).source },
  };
  const slot = { ...rectCut({ width: 20, height: 5, role: 'inner' }), id: 'slot' };
  const hole = placed(place(0, 12));

  it('is a hardware hole from an outline or a cut-out', () => {
    for (const of of [
      project(rectOutline(100, 60), hole),
      project(rectOutline(100, 60), slot, placed(place(0, 12), 'slot')),
    ]) {
      expect(graphProblems(of)).toEqual([]);
      expect(derivationRefusal(of, of.parts[0]!.features.at(-1)!)).toBeNull();
    }
  });

  it('is nothing else, and from nothing else', () => {
    const cutOut = { ...hole, kind: 'cut-contour', role: 'inner' } as Feature;
    for (const [of, rule] of [
      [project(stitching, placed(place(0, 12), 'stitch-1')), 'place-needs-outline'],
      [project(rectOutline(100, 60), cutOut), 'place-needs-hardware-hole'],
    ] as const) {
      expect(graphProblems(of)).toMatchObject([
        { code: 'DERIVATION_INCOMPATIBLE', facts: { featureId: 'hole-1', rule } },
      ]);
    }
  });
});

// ——— Any size, rounding, turn and side ————————————————————————————————————

const mm = (min: number, max: number) => fc.double({ min, max, noNaN: true }).map(quantise);

/** A rectangle with a rounding of its own on each corner, every side with some straight left. */
const arbRect = fc
  .record({
    width: mm(20, 400),
    height: mm(20, 400),
    shares: fc.tuple(...[0, 1, 2, 3].map(() => fc.double({ min: 0, max: 0.48, noNaN: true }))),
    rotation: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
    origin: fc.record({ x: mm(-300, 300), y: mm(-300, 300) }),
    role: fc.constantFrom<CutContour['role']>('outer', 'inner'),
  })
  .map(({ shares, ...rect }) => {
    const least = Math.min(rect.width, rect.height);
    const [bottomLeft, bottomRight, topRight, topLeft] = shares.map((s) => quantise(s! * least));
    return {
      ...rect,
      radii: {
        bottomLeft: bottomLeft!,
        bottomRight: bottomRight!,
        topRight: topRight!,
        topLeft: topLeft!,
      },
    };
  });

const arbAlong: fc.Arbitrary<FromEdge['along']> = fc.oneof(
  mm(-150, 150).map(middle),
  fc
    .tuple(fc.constantFrom('before' as const, 'after' as const), mm(-20, 150))
    .map(([side, inset]) => fromSide(side, inset)),
);

const arbPlace = fc
  .tuple(fc.integer({ min: 0, max: 3 }), mm(-20, 150), arbAlong)
  .map((op) => place(...op));

/**
 * Where a place on a rectangle is, by hand from its sizes: in from the side,
 * and along it from the middle or in from the side next to it, turned with it.
 */
function byHand(rect: RectSize, { edge, insetMm, along }: FromEdge): Vec2 {
  const { width, height, rotation = 0, origin = at(0, 0) } = rect;
  const into = rect.role === 'inner' ? -1 : 1;
  const inset = into * insetMm;
  const length = edge === 0 || edge === 2 ? height : width;
  const run =
    along.from === 'middle'
      ? length / 2 + along.offsetMm
      : along.side === 'before'
        ? into * along.insetMm
        : length - into * along.insetMm;
  const flat = [
    at(width - inset, run),
    at(width - run, height - inset),
    at(inset, height - run),
    at(run, inset),
  ][edge]!;
  const centre = Vec2Ops.add(origin, at(width / 2, height / 2));
  // As `pathForShape` turns the outline: a turn too small to be one is none.
  const turn = approxZero(rotation, EPS_ANGLE) ? 0 : rotation;
  return Vec2Ops.rotateAround(Vec2Ops.add(origin, flat), centre, turn);
}

describe('a place on any rectangle', () => {
  it('is its inset from the edge, whatever the size, the roundings, the turn and the side', () => {
    fc.assert(
      fc.property(arbRect, arbPlace, (rect, op) => {
        const found = placeFromEdge(cutEdge(rectCut(rect)), op);
        if (typeof found === 'string') throw new Error(found);
        expect(Vec2Ops.dist(found, byHand(rect, op))).toBeLessThan(EPS_LENGTH);
      }),
    );
  });

  it('stays on the edge of an outline whose turn is too small to be one', () => {
    // Shrunk by fast-check in the nightly run: 190 mm from the centre, a turn
    // evaluation leaves out is a whole EPS_LENGTH.
    const rect = { width: 234.6276, height: 20, rotation: 5.251349932677841e-10 };
    const op = place(0, 0, middle(150));
    const found = placeFromEdge(cutEdge(rectCut(rect)), op);
    expectAt(found, 234.6276, 160);
    expect(Vec2Ops.dist(found as Vec2, byHand(rect, op))).toBeLessThan(EPS_LENGTH);
  });

  it('is the same place on the same outline drawn as a path', () => {
    fc.assert(
      fc.property(arbRect, arbPlace, (rect, op) => {
        const outline = cutEdge(rectCut(rect));
        expect(placeFromEdge(drawn(outline.path, rect.role), op)).toEqual(
          placeFromEdge(outline, op),
        );
      }),
    );
  });

  it('the middle stays the middle, with four different corner roundings', () => {
    fc.assert(
      fc.property(arbRect, fc.integer({ min: 0, max: 3 }), (rect, edge) => {
        const rounded = placeFromEdge(cutEdge(rectCut(rect)), place(edge, 10));
        const sharp = placeFromEdge(
          cutEdge(rectCut({ ...rect, radii: uniformRadii(0) })),
          place(edge, 10),
        );
        if (typeof rounded === 'string' || typeof sharp === 'string') throw new Error('refused');
        expect(Vec2Ops.dist(rounded, sharp)).toBeLessThan(EPS_LENGTH);
      }),
    );
  });
});

/** A drawn outline of four sides, no two parallel, its corners rounded by different amounts. */
const arbQuad = fc
  .record({
    corners: fc.tuple(
      fc.record({ x: mm(-60, -40), y: mm(-60, -40) }),
      fc.record({ x: mm(40, 60), y: mm(-60, -40) }),
      fc.record({ x: mm(40, 60), y: mm(40, 60) }),
      fc.record({ x: mm(-60, -40), y: mm(40, 60) }),
    ),
    radii: fc.tuple(...[0, 1, 2, 3].map(() => mm(0, 12))),
    clockwise: fc.boolean(),
  })
  .map(({ corners, radii, clockwise }) => {
    const points = clockwise ? [...corners].reverse() : corners;
    // The last point first, so that rounding one leaves the others' numbers.
    let outline = polyline(points, true);
    for (const i of [3, 2, 1, 0]) {
      outline = roundPathVertex(outline, i, radii[i]!)?.path ?? outline;
    }
    return { points, outline };
  });

describe('a place on any four-sided outline', () => {
  it('is measured from the corners its sides would meet at, and square to them', () => {
    fc.assert(
      fc.property(
        arbQuad,
        fc.integer({ min: 0, max: 3 }),
        mm(0, 30),
        arbAlong,
        ({ points, outline }, edge, insetMm, along) => {
          const found = placeFromEdge(drawn(outline), place(edge, insetMm, along));
          if (typeof found === 'string') throw new Error(found);
          // Edge 0 runs from the second point, since the first is the last corner.
          const corner = (i: number) => points[(edge + 1 + i) % 4]!;
          const [from, to] = [corner(0), corner(1)];
          const offLine = (p: Vec2, a: Vec2, b: Vec2) => {
            const into = PathOps.signedArea(polyline(points, true)) > 0 ? 1 : -1;
            return (
              (into * Vec2Ops.cross(Vec2Ops.sub(b, a), Vec2Ops.sub(p, a))) / Vec2Ops.dist(a, b)
            );
          };
          expect(offLine(found, from, to)).toBeCloseTo(insetMm, 7);
          if (along.from === 'middle') {
            const way = Vec2Ops.normalise(Vec2Ops.sub(to, from));
            const off = Vec2Ops.dot(Vec2Ops.sub(found, Vec2Ops.midpoint(from, to)), way);
            expect(off).toBeCloseTo(along.offsetMm, 7);
          } else {
            const [a, b] = along.side === 'before' ? [corner(3), from] : [to, corner(2)];
            expect(offLine(found, a, b)).toBeCloseTo(along.insetMm, 7);
          }
        },
      ),
    );
  });
});

// ——— The inverse ————————————————————————————————————————————————————————

describe('measureFromEdge', () => {
  const anywhere = fc.record({ x: mm(-500, 500), y: mm(-500, 500) });

  const isBack = (outline: CutEdge, point: Vec2) => {
    const op = measureFromEdge(outline, point, 2);
    if (op === null) throw new Error('nothing to measure from');
    const back = placeFromEdge(outline, op);
    if (typeof back === 'string') throw new Error(back);
    expect(Vec2Ops.dist(back, point)).toBeLessThanOrEqual(QUANTUM_MM);
    expect(op.insetMm).toBe(quantise(op.insetMm));
  };

  it('puts a hole back where it is, within a quantum', () => {
    fc.assert(fc.property(arbRect, anywhere, (rect, p) => isBack(cutEdge(rectCut(rect)), p)));
    fc.assert(fc.property(arbQuad, anywhere, ({ outline }, p) => isBack(drawn(outline), p)));
  });

  it('measures from the nearest edge, and from its middle', () => {
    const outline = cutEdge(rectOutline(100, 60, 8));
    expect(measureFromEdge(outline, at(88, 35), 2)).toEqual(place(0, 12, middle(5)));
    expect(measureFromEdge(outline, at(30, 50), 2)).toEqual(place(1, 10, middle(20)));
    expect(measureFromEdge(outline, at(9, 28), 3)).toEqual({
      ...place(2, 9, middle(2)),
      radiusMm: 3,
    });
    // As near two edges: the first of them, so it is always the same one.
    expect(measureFromEdge(outline, at(90, 50), 2)).toEqual(place(0, 10, middle(20)));
  });

  it('finds nothing to measure from on a round outline', () => {
    expect(measureFromEdge(drawn(circle(at(0, 0), 40)), at(10, 0), 2)).toBeNull();
    const round = rectCut({ width: 40, height: 40, radii: uniformRadii(20) });
    expect(measureFromEdge(cutEdge(round), at(10, 10), 2)).toBeNull();
  });
});

// ——— What it will not do ————————————————————————————————————————————————

/** A strap: two long sides and a half-round end, the other end square. */
const strap = path(
  [
    line(at(0, 0), at(100, 0)),
    { kind: 'arc', centre: at(100, 15), radius: 15, startAngle: -Math.PI / 2, sweepAngle: Math.PI },
    line(at(100, 30), at(0, 30)),
    line(at(0, 30), at(0, 0)),
  ],
  true,
);

/** A square whose top edge is a drawn curve. */
const curvedTop = path(
  [
    line(at(0, 0), at(60, 0)),
    line(at(60, 0), at(60, 60)),
    cubic(at(60, 60), at(40, 80), at(20, 80), at(0, 60)),
    line(at(0, 60), at(0, 0)),
  ],
  true,
);

it('refuses a distance, a place or a size that is no number, naming it', () => {
  const outline = cutEdge(rectOutline(100, 60));
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
    expect(() => placeFromEdge(outline, place(0, bad))).toThrow(RangeError);
    expect(() => placeFromEdge(outline, place(0, 1, middle(bad)))).toThrow(String(bad));
    expect(() => placeFromEdge(outline, place(0, 1, fromSide('after', bad)))).toThrow(RangeError);
    expect(() => measureFromEdge(outline, at(bad, 1), 2)).toThrow(RangeError);
    expect(() => measureFromEdge(outline, at(1, 1), bad)).toThrow(String(bad));
  }
});

describe('a side that is not there to measure from', () => {
  it('is missing past the last corner, and on an outline with no corners', () => {
    const outline = cutEdge(rectOutline(100, 60));
    for (const edge of [4, 40, -1, 0.5]) {
      expect(placeFromEdge(outline, place(edge, 12))).toBe('missing');
    }
    expect(placeFromEdge(drawn(circle(at(0, 0), 40)), place(0, 12))).toBe('missing');
    // An outline no longer than nothing, whose corners are all one place.
    const speck = polyline([at(0, 0), at(3e-8, 0), at(0, 3e-8)], true);
    expect(placeFromEdge({ path: speck, anchors: [0, 0, 0], role: 'outer' }, place(0, 1))).toBe(
      'missing',
    );
    // An open line has no leather on either side of it.
    const open = polyline([at(0, 0), at(100, 0), at(100, 60), at(0, 60)], false);
    expect(placeFromEdge({ ...outline, path: open }, place(0, 12))).toBe('missing');
  });

  it('is missing where the corner at either end of it is', () => {
    const outline = cutEdge(rectOutline(100, 60));
    const [a, b, c, d] = outline.anchors;
    const without = { ...outline, anchors: [a!, null, c!, d!] };
    expect(b).not.toBeNull();
    expect(placeFromEdge(without, place(0, 12))).toBe('missing');
    expect(placeFromEdge(without, place(1, 12))).toBe('missing');
    expectAt(placeFromEdge(without, place(2, 12)), 12, 30);
  });

  it('is not straight where the roundings use it up, or it is a curve', () => {
    const strapEnd = rectCut({
      width: 100,
      height: 30,
      radii: { ...uniformRadii(0), bottomRight: 15, topRight: 15 },
    });
    expect(placeFromEdge(cutEdge(strapEnd), place(0, 12))).toBe('not-straight');
    // The long sides still meet the end's line where the corner would be.
    expectAt(placeFromEdge(cutEdge(strapEnd), place(1, 10)), 50, 20);
    expectAt(placeFromEdge(cutEdge(strapEnd), place(1, 10, fromSide('before', 20))), 80, 20);
    expect(placeFromEdge(drawn(curvedTop), place(1, 12))).toBe('not-straight');
    // Bent between its corners, as a slanted edge is where a strip parts it.
    const bent = polyline([at(0, 0), at(100, 0), at(100, 25), at(110, 35), at(0, 60)], true);
    const anchors = drawn(bent).anchors.filter((_, k) => k !== 1);
    expect(placeFromEdge({ path: bent, anchors, role: 'outer' }, place(0, 5))).toBe('not-straight');
  });

  it('has no corner where the edge beside it is a curve or turns right round', () => {
    // The break at the curve's end is a corner to be in the middle of, and no edge to be in from.
    expectAt(placeFromEdge(drawn(curvedTop), place(0, 12)), 48, 30);
    expect(placeFromEdge(drawn(curvedTop), place(0, 12, fromSide('after', 12)))).toBe('no-corner');
    expectAt(placeFromEdge(drawn(curvedTop), place(0, 12, fromSide('before', 12))), 48, 12);

    // Edge 0 of the strap is its top, from the half-round end.
    expect(placeFromEdge(drawn(strap), place(0, 10))).toBe('no-corner');
    expect(placeFromEdge(drawn(strap), place(0, 10, fromSide('before', 20)))).toBe('no-corner');
    expectAt(placeFromEdge(drawn(strap), place(0, 10, fromSide('after', 20))), 20, 20);
  });

  it('has no corner where the outline doubles back on itself', () => {
    const spur = polyline([at(0, 0), at(100, 0), at(100, 60), at(100, 30), at(0, 30)], true);
    // Straight back is no corner of a drawn path; one a derivation made could be.
    expect(placeFromEdge(drawn(spur), place(0, 12))).toBe('not-straight');
    const named: CutEdge = { path: spur, anchors: [100, 160, 190, 290, 320], role: 'outer' };
    expectAt(placeFromEdge(named, place(0, 12, fromSide('before', 10))), 88, 10);
    expect(placeFromEdge(named, place(0, 12, fromSide('after', 10)))).toBe('no-corner');
  });

  it('is each half of an edge a thumb notch is cut into, up to the notch', () => {
    const notched = path(
      [
        line(at(0, 0), at(100, 0)),
        line(at(100, 0), at(100, 60)),
        line(at(100, 60), at(60, 60)),
        { kind: 'arc', centre: at(50, 60), radius: 10, startAngle: 0, sweepAngle: -Math.PI },
        line(at(40, 60), at(0, 60)),
        line(at(0, 60), at(0, 0)),
      ],
      true,
    );
    // Corners: two at the right, the notch's start, its middle, two at the left.
    expectAt(placeFromEdge(drawn(notched), place(1, 10)), 80, 50);
    expect(placeFromEdge(drawn(notched), place(2, 10))).toBe('not-straight');
    expectAt(placeFromEdge(drawn(notched), place(3, 10)), 20, 50);
    expect(placeFromEdge(drawn(notched), place(3, 10, fromSide('before', 5)))).toBe('no-corner');
    expectAt(placeFromEdge(drawn(notched), place(3, 10, fromSide('after', 5))), 5, 50);
  });

  it('fails the hole by name, and never moves it to another edge', () => {
    const rounded = { ...uniformRadii(0), bottomRight: 30, topRight: 30 };
    const cases: [CutContour, FromEdge, string][] = [
      [rectOutline(100, 60), place(4, 12), 'missing'],
      [rectCut({ width: 100, height: 60, radii: rounded }), place(0, 12), 'not-straight'],
      [
        { ...rectOutline(100, 60), source: { kind: 'path', path: strap } },
        place(0, 12),
        'no-corner',
      ],
    ];
    for (const [outline, op, why] of cases) {
      const entry = entryOf(project(outline, placed(op)), 'hole-1');
      expect(entry).toMatchObject({
        ok: false,
        problem: {
          code: 'HOLE_NOT_PLACED',
          facts: { featureId: 'hole-1', sourceName: 'Outline', edge: op.edge, why },
        },
        location: { kind: 'path' },
      });
    }
  });

  it('names a size or a distance no hole can have', () => {
    for (const [op, parameter] of [
      [{ ...place(0, 12), radiusMm: 0 }, 'radius'],
      [{ ...place(0, 12), radiusMm: -2 }, 'radius'],
      [place(0, Number.NaN), 'inset'],
      [place(0, 12, middle(Number.POSITIVE_INFINITY)), 'position'],
      [place(0, 12, fromSide('after', Number.NaN)), 'inset'],
    ] as const) {
      expect(entryOf(project(rectOutline(100, 60), placed(op)), 'hole-1')).toMatchObject({
        ok: false,
        problem: { code: 'PARAMETER_INVALID', facts: { parameter } },
      });
    }
  });

  it('fails with its outline, as anything that follows it does', () => {
    const broken = rectCut({ width: Number.NaN, height: 60 });
    expect(entryOf(project(broken, placed(place(0, 12))), 'hole-1')).toMatchObject({
      ok: false,
      problem: { code: 'SOURCE_FAILED' },
    });
  });
});

it('is built again only when its outline changes', () => {
  const [cut, hole] = [rectOutline(100, 60), placed(place(0, 12))];
  const pathIn = (of: Project) => {
    const entry = evaluate(of).parts[0]!.features.find(({ feature }) => feature === hole)!;
    if (!entry.ok) throw new Error(entry.problem.code);
    return entry.path;
  };
  const first = pathIn(project(cut, hole));
  expect(pathIn(project(cut, hole))).toBe(first);
  expect(pathIn(project(rectOutline(140, 60), hole))).not.toBe(first);
  expect(approxEq(PathOps.length(first), 4 * Math.PI, EPS_LENGTH)).toBe(true);
});
