import { EPS_LENGTH, EPS_POINT } from '@leathercad/core';
import { PathOps, uniformRadii } from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { evaluate } from './evaluate.js';
import { DEFAULT_SETTINGS, type Feature, type GeometrySource } from './feature.js';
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
