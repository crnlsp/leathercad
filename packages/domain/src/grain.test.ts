import { EPS_ANGLE, EPS_POINT, approxEq } from '@leathercad/core';
import {
  PathOps,
  Vec2Ops,
  polyline,
  uniformRadii,
  type Path,
  type Vec2,
} from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { evaluate } from './evaluate.js';
import {
  DEFAULT_SETTINGS,
  type CutContour,
  type Feature,
  type FoldLine,
  type Part,
  type Project,
} from './feature.js';
import { grainMark } from './grain.js';
import { distanceToEdge, isOnMaterial, materialOf } from './material.js';

const base = (id: string, name: string) => ({ id, name, visible: true, locked: false });

const drawn = (path: Path, role: 'outer' | 'inner' = 'outer', id = 'cut-1'): CutContour => ({
  ...base(id, 'Outline'),
  kind: 'cut-contour',
  role,
  source: { kind: 'path', path },
});

const panel: CutContour = {
  ...base('cut-1', 'Outline'),
  kind: 'cut-contour',
  role: 'outer',
  source: {
    kind: 'shape',
    shape: {
      type: 'rect',
      origin: { x: 0, y: 0 },
      width: 120,
      height: 80,
      radii: uniformRadii(0),
      rotation: 0,
    },
  },
};

const fold = (path: Path): FoldLine => ({
  ...base('fold-1', 'Fold'),
  kind: 'fold-line',
  direction: 'valley',
  source: { kind: 'path', path },
});

function resolved(features: Feature[], grainDeg?: number) {
  const part: Part = {
    id: 'part-1',
    name: 'Panel',
    quantity: 1,
    ...(grainDeg === undefined ? {} : { grainDeg }),
    features,
  };
  const project: Project = { id: 'p', name: 'T', settings: DEFAULT_SETTINGS, parts: [part] };
  return evaluate(project).parts[0]!;
}

/** The angle of a direction, in degrees, folded onto [0, 180): a grain has no head. */
const lineDeg = (v: { x: number; y: number }): number =>
  ((((Math.atan2(v.y, v.x) * 180) / Math.PI) % 180) + 180) % 180;

describe('grainMark (9.22, E5)', () => {
  it('marks nothing on a piece whose grain is not said', () => {
    expect(grainMark(resolved([panel]))).toBeNull();
  });

  it('marks nothing on a part with no outline: there is no leather to mark', () => {
    expect(grainMark(resolved([], 30))).toBeNull();
  });

  it('sits at the centre of area of the outline, along the grain', () => {
    const mark = grainMark(resolved([panel], 30))!;
    expect(approxEq(mark.point.x, 60) && approxEq(mark.point.y, 40)).toBe(true);
    expect(approxEq(lineDeg(mark.direction), 30, 1e-9)).toBe(true);
    expect(approxEq(Vec2Ops.len(mark.direction), 1)).toBe(true);
    // As far from an edge as the short side allows.
    expect(approxEq(mark.roomMm, 40)).toBe(true);
  });

  it('moves onto the leather when the centre falls outside a U', () => {
    const u = polyline(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
        { x: 80, y: 100 },
        { x: 80, y: 20 },
        { x: 20, y: 20 },
        { x: 20, y: 100 },
        { x: 0, y: 100 },
      ],
      true,
    );
    const part = resolved([drawn(u)], 90);
    const mark = grainMark(part)!;
    expect(PathOps.containsPoint(u, PathOps.centreOfArea(u)!)).toBe(false);
    expect(isOnMaterial(materialOf(part), mark.point)).toBe(true);
    expect(mark.roomMm).toBeGreaterThan(EPS_POINT);
  });

  it('moves off a cut-out that covers the centre', () => {
    const ring = drawn(rectPath());
    const hole = drawn(circlePath(60, 40, 30), 'inner', 'hole-1');
    const part = resolved([ring, hole], 0);
    const mark = grainMark(part)!;
    expect(isOnMaterial(materialOf(part), mark.point)).toBe(true);
    expect(mark.roomMm).toBeGreaterThan(1);
  });

  it('marks nothing when no leather crosses the centre’s height', () => {
    // A U whose centre falls in its gap, with a slot across each arm there.
    const u = polyline(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
        { x: 80, y: 100 },
        { x: 80, y: 20 },
        { x: 20, y: 20 },
        { x: 20, y: 100 },
        { x: 0, y: 100 },
      ],
      true,
    );
    const y = PathOps.centreOfArea(u)!.y;
    const slot = (x0: number, id: string) =>
      drawn(
        polyline(
          [
            { x: x0, y: y - 2 },
            { x: x0 + 30, y: y - 2 },
            { x: x0 + 30, y: y + 2 },
            { x: x0, y: y + 2 },
          ],
          true,
        ),
        'inner',
        id,
      );
    expect(grainMark(resolved([drawn(u), slot(-5, 'hole-1'), slot(75, 'hole-2')], 90))).toBeNull();
  });

  it('stays at the centre when a fold crosses it square to the grain', () => {
    const across = fold(PathOps.polyline([at(60, 0), at(60, 80)], false));
    const mark = grainMark(resolved([panel, across], 0))!;
    expect(approxEq(mark.point.x, 60) && approxEq(mark.point.y, 40)).toBe(true);
  });

  it('moves clear of a fold it would be drawn along, however the piece is turned (9.31)', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 40, max: 400, noNaN: true }),
        fc.double({ min: 40, max: 400, noNaN: true }),
        fc.double({ min: 0, max: 180, maxExcluded: true, noNaN: true }),
        (width, height, turnDeg) => {
          const turn = (x: number, y: number) =>
            Vec2Ops.rotate(at(x, y), (turnDeg * Math.PI) / 180);
          const outline = polyline(
            [turn(0, 0), turn(width, 0), turn(width, height), turn(0, height)],
            true,
          );
          const down = PathOps.polyline([turn(0, height / 2), turn(width, height / 2)], false);
          const part = resolved([drawn(outline), fold(down)], turnDeg);
          const mark = grainMark(part)!;
          expect(isOnMaterial(materialOf(part), mark.point)).toBe(true);
          // The middle of one half: a quarter of the piece from its fold.
          expect(approxEq(PathOps.distanceToPath(down, mark.point), height / 4, 1e-6)).toBe(true);
        },
      ),
    );
  });

  it('is on the leather, along the grain, for any star-shaped piece and any grain', () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: 0.2, max: 1, noNaN: true }), { minLength: 3, maxLength: 12 }),
        fc.double({ min: 10, max: 400, noNaN: true }),
        fc.double({ min: 0, max: 180, maxExcluded: true, noNaN: true }),
        (radii, size, grainDeg) => {
          const outline = polyline(
            radii.map((r, i) => {
              const angle = (2 * Math.PI * i) / radii.length;
              return { x: size * r * Math.cos(angle), y: size * r * Math.sin(angle) };
            }),
            true,
          );
          const part = resolved([drawn(outline)], grainDeg);
          const mark = grainMark(part)!;
          const material = materialOf(part);
          expect(isOnMaterial(material, mark.point)).toBe(true);
          expect(approxEq(mark.roomMm, distanceToEdge(material, mark.point))).toBe(true);
          const off = Math.abs(lineDeg(mark.direction) - grainDeg);
          expect(Math.min(off, 180 - off)).toBeLessThan((EPS_ANGLE * 180) / Math.PI + 1e-9);
        },
      ),
    );
  });
});

function at(x: number, y: number): Vec2 {
  return { x, y };
}

function rectPath(): Path {
  return polyline(
    [
      { x: 0, y: 0 },
      { x: 120, y: 0 },
      { x: 120, y: 80 },
      { x: 0, y: 80 },
    ],
    true,
  );
}

function circlePath(x: number, y: number, r: number): Path {
  return PathOps.transform(
    polyline(
      Array.from({ length: 24 }, (_, i) => ({
        x: r * Math.cos((i * Math.PI) / 12),
        y: r * Math.sin((i * Math.PI) / 12),
      })),
      true,
    ),
    { a: 1, b: 0, c: 0, d: 1, e: x, f: y },
  );
}
