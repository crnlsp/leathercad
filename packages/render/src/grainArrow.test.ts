import { DEFAULT_SETTINGS, evaluate, grainMark, type Part, type Project } from '@leathercad/domain';
import { PathOps, Vec2Ops, uniformRadii } from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { buildDisplayList } from './buildDisplayList.js';
import { grainArrow } from './grainArrow.js';
import { GRAIN_ARROW } from './theme/index.js';

function strap(grainDeg?: number): Project {
  return {
    id: 'strap',
    name: 'Strap',
    settings: DEFAULT_SETTINGS,
    parts: [
      {
        id: 'part',
        name: 'Strap',
        quantity: 1,
        ...(grainDeg === undefined ? {} : { grainDeg }),
        features: [
          {
            id: 'cut',
            kind: 'cut-contour',
            role: 'outer',
            name: 'Outline',
            visible: true,
            locked: false,
            source: {
              kind: 'shape',
              shape: {
                type: 'rect',
                origin: { x: 0, y: 0 },
                width: 200,
                height: 30,
                radii: uniformRadii(0),
                rotation: 0,
              },
            },
          },
        ],
      },
    ],
  };
}

const point = fc.record({
  x: fc.double({ min: -500, max: 500, noNaN: true }),
  y: fc.double({ min: -500, max: 500, noNaN: true }),
});
const unit = fc.double({ min: 0, max: Math.PI, noNaN: true }).map((a) => ({
  x: Math.cos(a),
  y: Math.sin(a),
}));
const room = fc.double({ min: 0.5, max: 300, noNaN: true });

describe('the grain arrow (9.22)', () => {
  it('is a shaft along the grain, centred on its point, with a head at each end', () => {
    fc.assert(
      fc.property(point, unit, room, (at, direction, roomMm) => {
        const strokes = grainArrow({ partId: 'p', point: at, direction, roomMm });
        const length = Math.min(GRAIN_ARROW.lengthMm, 2 * roomMm * GRAIN_ARROW.ofRoom);
        // Two ends of three strokes each — half the shaft and the head's two
        // sides — every one drawn from its end's tip.
        expect(strokes).toHaveLength(6);
        const tips = [strokes[0]!, strokes[3]!].map((stroke) => PathOps.start(stroke)!);
        for (const [i, stroke] of strokes.entries()) {
          expect(Vec2Ops.dist(PathOps.start(stroke)!, tips[Math.floor(i / 3)]!)).toBe(0);
        }
        const [to, from] = tips as [typeof at, typeof at];
        expect(Vec2Ops.dist(Vec2Ops.midpoint(from, to), at)).toBeCloseTo(0, 9);
        expect(Vec2Ops.dot(Vec2Ops.sub(to, from), direction)).toBeCloseTo(length, 9);
        // Each half of the shaft reaches the centre.
        expect(Vec2Ops.dist(PathOps.end(strokes[0]!)!, at)).toBeCloseTo(0, 9);
        expect(Vec2Ops.dist(PathOps.end(strokes[3]!)!, at)).toBeCloseTo(0, 9);
        // A head's sides are its length, each side of the shaft alike.
        const head = Math.min(GRAIN_ARROW.headMm, length / 3);
        for (const i of [1, 2, 4, 5]) expect(PathOps.length(strokes[i]!)).toBeCloseTo(head, 9);
      }),
    );
  });

  it('stays within its room, so it never crosses a cut line', () => {
    fc.assert(
      fc.property(point, unit, room, (at, direction, roomMm) => {
        for (const path of grainArrow({ partId: 'p', point: at, direction, roomMm })) {
          for (const vertex of PathOps.vertices(path)) {
            expect(Vec2Ops.dist(vertex, at)).toBeLessThan(roomMm);
          }
        }
      }),
    );
  });

  it('is drawn on the board in the marking role for a piece whose grain is said', () => {
    const resolved = evaluate(strap(0));
    const marks = buildDisplayList(resolved).items.filter(
      (item) => item.kind === 'path' && item.role === 'mark',
    );
    expect(marks).toEqual(
      grainArrow(grainMark(resolved.parts[0]!)!).map((path) =>
        expect.objectContaining({ kind: 'path', role: 'mark', path }),
      ),
    );
  });

  it('is not drawn when the grain is not said', () => {
    const items = buildDisplayList(evaluate(strap())).items;
    expect(items.some((item) => item.kind === 'path' && item.role === 'mark')).toBe(false);
  });

  // Domain decides where the arrow goes and cannot read how long the theme
  // draws it: a longer arrow, or wider heads, fails here.
  it('is drawn clear of a hole punched on its line, heads included (9.31)', () => {
    fc.assert(
      fc.property(
        // Along the grain from the hole's rim to the arrow's middle, and off its
        // line. Even steps: `fc.double` would put nearly all of them by zero.
        fc.integer({ min: -200, max: 400 }).map((n) => n / 10),
        fc.integer({ min: 1, max: 40 }).map((n) => n / 2),
        fc.integer({ min: 0, max: 40 }).map((n) => n / 10),
        fc.boolean(),
        (gap, radius, past, onLine) => {
          const centre = { x: 200 + radius + gap, y: 100 + (onLine ? 0 : radius + past) };
          const part = {
            ...strap(0).parts[0]!,
            features: [
              {
                id: 'cut',
                kind: 'cut-contour' as const,
                role: 'outer' as const,
                name: 'Outline',
                visible: true,
                locked: false,
                source: {
                  kind: 'shape' as const,
                  shape: {
                    type: 'rect' as const,
                    origin: { x: 0, y: 0 },
                    width: 400,
                    height: 200,
                    radii: uniformRadii(0),
                    rotation: 0,
                  },
                },
              },
              {
                id: 'rivet',
                kind: 'hardware-hole' as const,
                hardwareType: 'rivet' as const,
                name: 'Rivet',
                visible: true,
                locked: false,
                source: {
                  kind: 'shape' as const,
                  shape: { type: 'circle' as const, centre, radius },
                },
              },
            ],
          };
          const mark = grainMark(evaluate({ ...strap(), parts: [part] }).parts[0]!)!;
          for (const stroke of grainArrow(mark))
            expect(PathOps.distanceToPath(stroke, centre)).toBeGreaterThan(radius);
        },
      ),
      { numRuns: 1000 },
    );
  });

  // The share of its room the arrow takes is the theme's too.
  it('is drawn clear of a divider stitched across the middle, heads included (9.31)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 100, max: 300 }),
        fc.integer({ min: 30, max: 120 }),
        fc.integer({ min: 0, max: 38 }).map((n) => n / 10),
        (width, height, phase) => {
          const base = { visible: true, locked: false };
          const part: Part = {
            ...strap(0).parts[0]!,
            features: [
              {
                ...base,
                id: 'cut',
                kind: 'cut-contour' as const,
                role: 'outer' as const,
                name: 'Outline',
                source: {
                  kind: 'shape' as const,
                  shape: {
                    type: 'rect' as const,
                    origin: { x: 0, y: 0 },
                    width,
                    height,
                    radii: uniformRadii(0),
                    rotation: 0,
                  },
                },
              },
              {
                ...base,
                id: 'divider',
                kind: 'stitch-line' as const,
                name: 'Divider',
                source: {
                  kind: 'path' as const,
                  path: PathOps.polyline(
                    [
                      { x: width / 2, y: 3 + phase },
                      { x: width / 2, y: height - 3 },
                    ],
                    false,
                  ),
                },
              },
              {
                ...base,
                id: 'holes',
                kind: 'stitch-hole-set' as const,
                name: 'Stitch holes',
                source: {
                  kind: 'derived' as const,
                  sourceId: 'divider',
                  op: {
                    type: 'stitch-holes' as const,
                    pitchMm: 3.85,
                    mode: 'fit-whole' as const,
                    corners: 'hole-at-corner' as const,
                  },
                },
              },
            ],
          };
          const resolved = evaluate({ ...strap(), parts: [part] }).parts[0]!;
          const strokes = grainArrow(grainMark(resolved)!);
          const holes = resolved.features.flatMap((e) => (e.ok ? (e.holes?.holes ?? []) : []));
          expect(holes.length).toBeGreaterThan(1);
          for (const stroke of strokes)
            for (const hole of holes)
              expect(PathOps.distanceToPath(stroke, hole.point)).toBeGreaterThan(0.5);
        },
      ),
    );
  });
});
