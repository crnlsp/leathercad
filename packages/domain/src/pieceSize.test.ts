import { EPS_LENGTH, EPS_POINT, formatNumber, quantise } from '@leathercad/core';
import { MatOps, PathOps, Shapes, uniformRadii, type Path } from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { evaluate, pathForShape } from './evaluate.js';
import {
  DEFAULT_SETTINGS,
  type Feature,
  type GeometrySource,
  type MirrorAxis,
  type Project,
} from './feature.js';
import { pieceSize, type PieceSize } from './pieceSize.js';

const outlineFrom = (source: GeometrySource, extra: Partial<Feature> = {}): Feature =>
  ({
    id: 'outline',
    kind: 'cut-contour',
    role: 'outer',
    name: 'Outline',
    visible: true,
    locked: false,
    source,
    ...extra,
  }) as Feature;

const rect = (
  width: number,
  height: number,
  { rotation = 0, radius = 0, x = 0, y = 0 } = {},
): GeometrySource => ({
  kind: 'shape',
  shape: {
    type: 'rect',
    origin: { x, y },
    width,
    height,
    radii: uniformRadii(radius),
    rotation,
  },
});

function sizeOf(...features: Feature[]): PieceSize | null {
  const { parts } = evaluate({
    id: 'p',
    name: 'Test',
    settings: DEFAULT_SETTINGS,
    parts: [{ id: 'part', name: 'Panel', quantity: 1, features }],
  });
  return pieceSize(parts[0]!);
}

/** A stitch line, and the outline a seam allowance grows round it. */
const grown = (source: GeometrySource, distanceMm: number): Feature[] => [
  {
    id: 'stitch',
    kind: 'stitch-line',
    name: 'Stitch line',
    visible: true,
    locked: false,
    source,
  } as Feature,
  outlineFrom({
    kind: 'derived',
    sourceId: 'stitch',
    op: { type: 'offset', distanceMm, side: 'outward', run: { kind: 'whole' } },
  }),
];

const mm = fc.double({ min: 1, max: 1000, noNaN: true });
const placed = fc.record({
  rotation: fc.double({ min: -7, max: 7, noNaN: true }),
  x: fc.double({ min: -500, max: 500, noNaN: true }),
  y: fc.double({ min: -500, max: 500, noNaN: true }),
});

describe('pieceSize', () => {
  it('reads a rounded panel to its edges, not between its corners', () => {
    expect(sizeOf(outlineFrom(rect(97, 67, { radius: 5 })))).toEqual({
      widthMm: 97,
      heightMm: 67,
    });
  });

  it('is a rectangle’s own width and height, wherever it lies and however it is turned', () => {
    fc.assert(
      fc.property(mm, mm, placed, (width, height, where) => {
        const size = sizeOf(outlineFrom(rect(width, height, where)))!;
        expect(Math.abs(size.widthMm - width)).toBeLessThan(EPS_LENGTH);
        expect(Math.abs(size.heightMm - height)).toBeLessThan(EPS_LENGTH);
      }),
    );
  });

  it('counts a seam allowance both sides, the stitch line it grew from turned or not', () => {
    fc.assert(
      fc.property(mm, mm, placed, fc.double({ min: 0.5, max: 20, noNaN: true }), (w, h, at, d) => {
        const size = sizeOf(...grown(rect(w, h, at), d))!;
        expect(Math.abs(size.widthMm - (w + 2 * d))).toBeLessThan(EPS_POINT);
        expect(Math.abs(size.heightMm - (h + 2 * d))).toBeLessThan(EPS_POINT);
      }),
    );
  });

  it('is the box a round or a drawn outline fills', () => {
    const circle = { type: 'circle', centre: { x: 3, y: 4 }, radius: 50 } as const;
    const round = sizeOf(outlineFrom({ kind: 'shape', shape: circle }))!;
    expect(round.widthMm).toBeCloseTo(100, 6);
    expect(round.heightMm).toBeCloseTo(100, 6);

    const triangle = PathOps.polyline(
      [
        { x: 0, y: 0 },
        { x: 80, y: 0 },
        { x: 20, y: 45 },
      ],
      true,
    );
    expect(sizeOf(outlineFrom({ kind: 'path', path: triangle }))).toEqual({
      widthMm: 80,
      heightMm: 45,
    });
  });

  it('is null with no outline to cut: none, one hidden, or one that failed', () => {
    expect(sizeOf()).toBeNull();
    expect(sizeOf(outlineFrom(rect(50, 40), { visible: false }))).toBeNull();
    const collapsed = outlineFrom({
      kind: 'derived',
      sourceId: 'stitch',
      op: { type: 'offset', distanceMm: 60, side: 'inward', run: { kind: 'whole' } },
    });
    expect(sizeOf(grown(rect(50, 40), 3)[0]!, collapsed)).toBeNull();
  });
});

/** `sourceId` seen in a mirror: a feature of another piece, or of this one. */
const mirrorOf = (sourceId: string, axis: MirrorAxis, glideMm = 0): GeometrySource =>
  ({ kind: 'derived', sourceId, op: { type: 'mirror', axis, glideMm } }) as GeometrySource;

/** A project of pieces, each the features it is made of. */
const pieces = (...parts: Feature[][]): Project => ({
  id: 'p',
  name: 'Test',
  settings: DEFAULT_SETTINGS,
  parts: parts.map((features, i) => ({ id: `part${i}`, name: 'Panel', quantity: 1, features })),
});

const sizesIn = (project: Project): (PieceSize | null)[] => evaluate(project).parts.map(pieceSize);

/** The features renamed, and what follows them in the same piece with them. */
const named = (suffix: string, features: Feature[]): Feature[] =>
  features.map((feature) => ({
    ...feature,
    id: feature.id + suffix,
    ...(feature.source.kind === 'derived'
      ? { source: { ...feature.source, sourceId: feature.source.sourceId + suffix } }
      : {}),
  })) as Feature[];

function expectSame(a: PieceSize | null, b: PieceSize | null): void {
  expect(Math.abs(a!.widthMm - b!.widthMm)).toBeLessThan(EPS_POINT);
  expect(Math.abs(a!.heightMm - b!.heightMm)).toBeLessThan(EPS_POINT);
}

const axisLine = fc.record({
  kind: fc.constant('line' as const),
  origin: fc.record({
    x: fc.double({ min: -500, max: 500, noNaN: true }),
    y: fc.double({ min: -500, max: 500, noNaN: true }),
  }),
  angleRad: fc.double({ min: 0, max: Math.PI, maxExcluded: true, noNaN: true }),
});

/** An outline of each kind a piece can have: a rectangle, one grown, a circle, a drawn one. */
const anyOutline: fc.Arbitrary<Feature[]> = fc.oneof(
  fc.tuple(mm, mm, placed).map(([w, h, at]) => [outlineFrom(rect(w, h, at))]),
  fc
    .tuple(mm, mm, placed, fc.double({ min: 0.5, max: 20, noNaN: true }))
    .map(([w, h, at, d]) => grown(rect(w, h, at), d)),
  mm.map((radius) => [
    outlineFrom({ kind: 'shape', shape: { type: 'circle', centre: { x: 3, y: 4 }, radius } }),
  ]),
  fc.tuple(mm, mm, mm).map(([across, up, over]) => [
    outlineFrom({
      kind: 'path',
      path: PathOps.polyline(
        [
          { x: 0, y: 0 },
          { x: across, y: 0 },
          { x: over, y: up },
        ],
        true,
      ),
    }),
  ]),
);

describe('pieceSize of a mirrored piece', () => {
  it('is its original’s, however either is turned, and of a mirror of the mirror', () => {
    fc.assert(
      fc.property(anyOutline, axisLine, axisLine, mm, (outline, axis, again, glide) => {
        const [original, mirrored, twice] = sizesIn(
          pieces(
            outline,
            [outlineFrom(mirrorOf('outline', axis, glide), { id: 'mirrored' })],
            [outlineFrom(mirrorOf('mirrored', again, -glide), { id: 'twice' })],
          ),
        );
        expectSame(mirrored!, original!);
        expectSame(twice!, original!);
      }),
    );
  });

  it('is its original’s when mirrored about a fold, whichever way the fold runs', () => {
    fc.assert(
      fc.property(anyOutline, axisLine, (outline, { origin, angleRad }) => {
        const end = {
          x: origin.x + Math.cos(angleRad) * 50,
          y: origin.y + Math.sin(angleRad) * 50,
        };
        const fold = {
          id: 'fold',
          kind: 'fold-line',
          direction: 'valley',
          name: 'Fold',
          visible: true,
          locked: false,
          source: { kind: 'path', path: PathOps.polyline([origin, end]) },
        } as Feature;
        const [original, mirrored] = sizesIn(
          pieces(
            [...outline, fold],
            [
              outlineFrom(mirrorOf('outline', { kind: 'fold', foldId: 'fold' }), {
                id: 'mirrored',
              }),
            ],
          ),
        );
        expectSame(mirrored!, original!);
      }),
    );
  });

  it('counts a seam allowance grown from a mirrored stitch line as the original’s does', () => {
    fc.assert(
      fc.property(
        mm,
        mm,
        placed,
        axisLine,
        fc.double({ min: 0.5, max: 20, noNaN: true }),
        (w, h, at, axis, d) => {
          const [, outline] = named('2', grown(rect(w, h, at), d)) as [Feature, Feature];
          const line = {
            ...grown(rect(w, h, at), d)[0]!,
            id: 'stitch2',
            source: mirrorOf('stitch', axis),
          } as Feature;
          const [original, mirrored] = sizesIn(pieces(grown(rect(w, h, at), d), [line, outline]));
          expectSame(mirrored!, original!);
        },
      ),
    );
  });

  it('follows its original when that is turned, converted or replaced by the same line', () => {
    const axis: MirrorAxis = { kind: 'line', origin: { x: 200, y: 0 }, angleRad: Math.PI / 2 };
    const counterpart = [outlineFrom(mirrorOf('outline', axis), { id: 'mirrored' })];
    const stitched = grown(rect(100, 50, { rotation: 1.1 }), 5);
    expectSame(sizesIn(pieces(stitched, counterpart))[1]!, { widthMm: 110, heightMm: 60 });

    // The stitch line is deleted and the outline kept as drawn: the very same
    // path object, said the way nearest to how it lies now, for either piece.
    const grownPath = evaluate(pieces(stitched, counterpart)).parts[0]!.features[1]!;
    const kept = outlineFrom({ kind: 'path', path: grownPath.ok ? grownPath.path : null! });
    const [original, mirrored] = sizesIn(pieces([kept], counterpart));
    expectSame(original!, { widthMm: 60, heightMm: 110 });
    expectSame(mirrored!, original!);

    const [turned, follows] = sizesIn(
      pieces([outlineFrom(rect(80, 30, { rotation: 1 }))], counterpart),
    );
    expectSame(turned!, { widthMm: 80, heightMm: 30 });
    expectSame(follows!, { widthMm: 80, heightMm: 30 });
  });

  it('reads as the number typed, on the original, its mirror and a dimension across it', () => {
    // 40.75 is a tie at a tenth, where the last bit of a sum decided.
    const typed = fc.integer({ min: 20, max: 20_000 }).map((n) => quantise(n * 0.05));
    fc.assert(
      fc.property(typed, typed, placed, axisLine, (w, h, at, axis) => {
        const across = {
          id: 'across',
          kind: 'measurement',
          name: 'Across',
          visible: true,
          locked: false,
          source: {
            kind: 'measurement',
            measure: 'aligned',
            a: { kind: 'anchor', featureId: 'outline', anchor: 0 },
            b: { kind: 'anchor', featureId: 'outline', anchor: 1 },
            offsetMm: 5,
            precision: 1,
          },
        } as Feature;
        const { parts } = evaluate(
          pieces(
            [outlineFrom(rect(w, h, at)), across],
            [outlineFrom(mirrorOf('outline', axis), { id: 'mirrored' })],
          ),
        );
        const dimension = parts[0]!.features[1]!;
        const [first, second] = [formatNumber(w, 1), formatNumber(h, 1)];
        // Corner 0 to corner 1 is one side or the other, by how anchors run.
        expect([first, second]).toContain(dimension.ok ? dimension.text!.layout.text : null);
        for (const part of parts) {
          const { widthMm, heightMm } = pieceSize(part)!;
          expect([formatNumber(widthMm, 1), formatNumber(heightMm, 1)]).toEqual([first, second]);
        }
      }),
    );
  });
});

describe('pieceSize of a drawn outline', () => {
  const drawn = (path: Path): PieceSize => sizeOf(outlineFrom({ kind: 'path', path }))!;
  const turn = fc.double({ min: -7, max: 7, noNaN: true });
  const near = (a: number, b: number): boolean => Math.abs(a - b) < EPS_POINT;

  it('is a converted rectangle’s own two numbers, rounded or not, turned by anything', () => {
    const corners = fc.double({ min: 0, max: 0.49, noNaN: true });
    fc.assert(
      fc.property(mm, mm, placed, corners, (w, h, at, part) => {
        const source = rect(w, h, { ...at, radius: Math.min(w, h) * part });
        if (source.kind !== 'shape') throw new Error('not a shape');
        const { widthMm, heightMm } = drawn(pathForShape(source.shape));
        expect(
          (near(widthMm, w) && near(heightMm, h)) || (near(widthMm, h) && near(heightMm, w)),
          `${String(widthMm)} × ${String(heightMm)}`,
        ).toBe(true);
      }),
    );
  });

  it('is said the way nearest to how it lies', () => {
    const at = (degrees: number): number[] => {
      const { shape } = rect(100, 50, { rotation: (degrees * Math.PI) / 180 }) as Extract<
        GeometrySource,
        { kind: 'shape' }
      >;
      const { widthMm, heightMm } = drawn(pathForShape(shape));
      return [Math.round(widthMm), Math.round(heightMm)];
    };
    for (const turned of [0, 30, 44, 45, -30, 170, 225]) expect(at(turned)).toEqual([100, 50]);
    for (const turned of [46, 60, 90, 120, -80, 135]) expect(at(turned)).toEqual([50, 100]);
  });

  it('is what its counterpart says too, and what an allowance round it grows', () => {
    const { shape } = rect(100, 50, { rotation: 0.4 }) as Extract<
      GeometrySource,
      { kind: 'shape' }
    >;
    const stitched = grown({ kind: 'path', path: pathForShape(shape) }, 5);
    const axis: MirrorAxis = { kind: 'line', origin: { x: 0, y: 0 }, angleRad: 1.1 };
    const sizes = sizesIn(
      pieces(stitched, [outlineFrom(mirrorOf('outline', axis), { id: 'mirrored' })]),
    );
    for (const size of sizes) expectSame(size, { widthMm: 110, heightMm: 60 });
  });

  it('is the box it fills, to the last bit, lying straight or with any side aslant', () => {
    const box = (path: Path): PieceSize => {
      const { minX, maxX, minY, maxY } = PathOps.bbox(path)!;
      return { widthMm: maxX - minX, heightMm: maxY - minY };
    };
    const straight = Shapes.roundedRect({ x: 0.1, y: 0.2 }, 100.3, 50.7, uniformRadii(4));
    expect(drawn(straight)).toEqual(box(straight));

    // A rectangle with one corner cut off, or pulled out: never square again.
    fc.assert(
      fc.property(
        mm,
        mm,
        turn,
        fc.double({ min: 0.01, max: 0.9, noNaN: true }),
        (w, h, by, cut) => {
          const turned = MatOps.fromRotation(by);
          const slanted = PathOps.transform(
            PathOps.polyline(
              [
                { x: 0, y: 0 },
                { x: w, y: 0 },
                { x: w, y: h },
                { x: 0, y: h * cut },
              ],
              true,
            ),
            turned,
          );
          expect(drawn(slanted)).toEqual(box(slanted));
        },
      ),
    );
    // Straight sides one way only, joined by curves, have no second side.
    const slot = PathOps.transform(
      Shapes.roundedRect({ x: 0, y: 0 }, 60, 20, uniformRadii(10)),
      MatOps.fromRotation(0.5),
    );
    expect(drawn(slot)).toEqual(box(slot));
  });
});
