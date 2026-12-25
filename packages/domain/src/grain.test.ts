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
  type HardwareHole,
  type Part,
  type Project,
  type StitchHoleSet,
  type StitchLine,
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

  it('moves to the middle of a curved strip whose centre is beside its edge, however it is turned (9.31)', () => {
    // A knife sheath's welt: its centre of area was 1.2 mm inside its inner
    // edge, and the arrow drawn there was a 1.5 mm speck.
    fc.assert(
      fc.property(
        fc.double({ min: 8, max: 40, noNaN: true }),
        fc.double({ min: 40, max: 200, noNaN: true }),
        fc.double({ min: 0.4, max: 2.6, noNaN: true }),
        fc.double({ min: 0, max: 180, maxExcluded: true, noNaN: true }),
        (width, inner, sweep, turnDeg) => {
          const turn = (turnDeg * Math.PI) / 180;
          const arc = (radius: number) =>
            Array.from({ length: 41 }, (_, i) => {
              const angle = turn + sweep * (i / 40 - 0.5);
              return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
            });
          const strip = polyline([...arc(inner + width), ...arc(inner).reverse()], true);
          fc.pre(PathOps.containsPoint(strip, PathOps.centreOfArea(strip)!));
          fc.pre(sweep * inner > 2 * width);
          // Its grain along the strip, at its middle.
          const mark = grainMark(resolved([drawn(strip)], (turnDeg + 90) % 180))!;
          // Within what 40 straight sides leave of each arc.
          expect(mark.roomMm).toBeGreaterThan(Math.min(6, width / 2) - 0.25);
        },
      ),
    );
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

  it('moves along the grain clear of the holes punched where it would be drawn (9.31)', () => {
    // A strap with its adjustment holes along the middle, wherever they start.
    fc.assert(
      fc.property(
        fc.double({ min: 10, max: 140, noNaN: true }),
        fc.integer({ min: 1, max: 9 }),
        fc.double({ min: 0, max: 180, maxExcluded: true, noNaN: true }),
        fc.boolean(),
        (first, count, turnDeg, inARow) => {
          const turn = (x: number, y: number) =>
            Vec2Ops.rotate(at(x, y), (turnDeg * Math.PI) / 180);
          const strap = drawn(
            polyline([turn(0, 0), turn(200, 0), turn(200, 18), turn(0, 18)], true),
          );
          const centres = Array.from({ length: count + 1 }, (_, i) => turn(first + 6 * i, 9));
          const row = PathOps.polyline([centres[0]!, centres.at(-1)!], false);
          const holes = inARow ? holeRow(row, 6, 1) : centres.map((c, i) => rivet(c, 1, i));
          const mark = grainMark(resolved([strap, ...holes], turnDeg))!;
          // A strap 18 mm wide has 9 mm of room, and no arrow is drawn past its room.
          for (const centre of centres) expect(Vec2Ops.dist(mark.point, centre)).toBeGreaterThan(9);
          expect(approxEq(mark.roomMm, 9, 1e-6)).toBe(true);
        },
      ),
    );
  });

  it('moves off a hole only where one is in its way, and stays on the leather (9.31)', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            x: fc.double({ min: 5, max: 115, noNaN: true }),
            y: fc.double({ min: 5, max: 75, noNaN: true }),
            r: fc.double({ min: 0.5, max: 4, noNaN: true }),
          }),
          { minLength: 1, maxLength: 6 },
        ),
        fc.double({ min: 0, max: 180, maxExcluded: true, noNaN: true }),
        (holes, grainDeg) => {
          const part = resolved(
            [panel, ...holes.map((h, i) => rivet(at(h.x, h.y), h.r, i))],
            grainDeg,
          );
          const centre = grainMark(resolved([panel], grainDeg))!;
          const mark = grainMark(part)!;
          expect(grainMark(part)).toEqual(mark);
          expect(mark.direction).toEqual(centre.direction);
          expect(isOnMaterial(materialOf(part), mark.point)).toBe(true);
          // Moved along the grain or not at all.
          const by = Vec2Ops.sub(mark.point, centre.point);
          expect(Math.abs(Vec2Ops.dot(by, Vec2Ops.perp(mark.direction)))).toBeLessThan(1e-6);

          /** Whether the arrow's line, as long as it can be, meets a hole. */
          const meets = (from: Vec2, roomMm: number): boolean => {
            const reach = Vec2Ops.scale(mark.direction, Math.min(roomMm, 20));
            const arrow = PathOps.polyline(
              [Vec2Ops.sub(from, reach), Vec2Ops.add(from, reach)],
              false,
            );
            return holes.some((h) => PathOps.distanceToPath(arrow, at(h.x, h.y)) <= h.r);
          };
          const moved = Vec2Ops.len(by) > EPS_POINT;
          if (moved) expect(meets(mark.point, mark.roomMm)).toBe(false);
          // Nothing within the arrow's reach and its 2 mm: nothing moves.
          const near = holes.some((h) => Vec2Ops.dist(at(h.x, h.y), centre.point) <= 20 + h.r + 2);
          if (!near) expect(moved).toBe(false);
        },
      ),
    );
  });

  it('moves out of a hole it stood well inside, on a narrow piece or a large one (9.31)', () => {
    for (const [width, height, radius] of [
      [100, 12, 4.5],
      [300, 200, 20],
    ] as const) {
      const outline = polyline([at(0, 0), at(width, 0), at(width, height), at(0, height)], true);
      const hole = at(width / 2, height / 2);
      const mark = grainMark(resolved([drawn(outline), rivet(hole, radius, 0)], 0))!;
      const reach = Math.min(mark.roomMm, 20);
      expect(Vec2Ops.dist(mark.point, hole), `${width} × ${height}`).toBeGreaterThan(
        radius + reach,
      );
    }
  });

  it('clears a hole of any size wherever a stretch beside it holds the arrow (9.31)', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 40, max: 400, noNaN: true }),
        fc.double({ min: 8, max: 200, noNaN: true }),
        fc.integer({ min: 0, max: 100 }).map((n) => n / 100),
        fc.integer({ min: 5, max: 95 }).map((n) => n / 100),
        (width, height, along, size) => {
          const radius = Math.min((size * height) / 2, width / 4);
          const hole = at(radius + along * (width - 2 * radius), height / 2);
          const outline = polyline(
            [at(0, 0), at(width, 0), at(width, height), at(0, height)],
            true,
          );
          const part = resolved([drawn(outline), rivet(hole, radius, 0)], 0);
          const mark = grainMark(part)!;
          expect(isOnMaterial(materialOf(part), mark.point)).toBe(true);

          const reach = Math.min(height / 2, 20);
          const longest = Math.max(hole.x, width - hole.x) - radius - 2;
          fc.pre(longest / 2 > reach);
          expect(Vec2Ops.dist(mark.point, hole)).toBeGreaterThan(radius + reach);
        },
      ),
    );
  });

  it('keeps to one side of a fold along the grain while it clears a hole there', () => {
    const down = fold(PathOps.polyline([at(0, 40), at(120, 40)], false));
    const beside = grainMark(resolved([panel, down], 0))!;
    const mark = grainMark(resolved([panel, down, rivet(beside.point, 2, 0)], 0))!;
    expect(approxEq(mark.point.y, beside.point.y)).toBe(true);
    expect(Vec2Ops.dist(mark.point, beside.point)).toBeGreaterThan(20);
  });

  it('stays where it was when holes leave no clear stretch, rather than vanishing', () => {
    const everywhere = Array.from({ length: 12 }, (_, i) => rivet(at(5 + 10 * i, 40), 2, i));
    const mark = grainMark(resolved([panel, ...everywhere], 0))!;
    expect(approxEq(mark.point.x, 60) && approxEq(mark.point.y, 40)).toBe(true);
  });

  it('stays at the centre when the holes are beside it or further than it is drawn', () => {
    for (const hole of [at(60, 60), at(95, 40)]) {
      const mark = grainMark(resolved([panel, rivet(hole, 2, 0)], 0))!;
      expect(approxEq(mark.point.x, 60) && approxEq(mark.point.y, 40)).toBe(true);
    }
  });

  it('moves clear of stitching across the middle, as a pocket’s divider is (9.31)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 100, max: 240 }),
        fc.integer({ min: 30, max: 100 }),
        fc.integer({ min: 20, max: 80 }).map((n) => n / 10),
        fc.integer({ min: 0, max: 100 }).map((n) => n / 100),
        (width, height, bottom, phase) => {
          const outline = drawn(
            polyline([at(0, 0), at(width, 0), at(width, height), at(0, height)], true),
          );
          const x = width / 2;
          const divider = PathOps.polyline([at(x, bottom + phase), at(x, height - 3)], false);
          const part = resolved([outline, ...stitched(divider)], 0);
          const mark = grainMark(part)!;
          const holes = part.features.flatMap((e) => (e.ok ? (e.holes?.holes ?? []) : []));
          const reach = Math.min(0.6 * mark.roomMm, 20);
          const arrow = PathOps.polyline(
            [at(mark.point.x - reach, mark.point.y), at(mark.point.x + reach, mark.point.y)],
            false,
          );
          for (const hole of holes)
            expect(PathOps.distanceToPath(arrow, hole.point)).toBeGreaterThan(0.5);
          expect(approxEq(mark.point.y, height / 2, 1e-6)).toBe(true);
        },
      ),
    );
  });

  it('never moves for stitching that only follows the edges, on any piece (9.31)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 12, max: 300 }),
        fc.integer({ min: 12, max: 300 }),
        fc.integer({ min: 15, max: 50 }).map((n) => n / 10),
        fc.integer({ min: 0, max: 179 }),
        fc.boolean(),
        (width, height, inset, grainDeg, mirrored) => {
          const outline = drawn(
            polyline([at(0, 0), at(width, 0), at(width, height), at(0, height)], true),
          );
          const [line, holes] = stitched(rectPath());
          const along: Feature = {
            ...line,
            source: {
              kind: 'derived',
              sourceId: outline.id,
              op: { type: 'offset', distanceMm: inset, side: 'inward', run: { kind: 'whole' } },
            },
          };
          const copy: Feature = {
            ...holes,
            id: 'holes-2',
            source: {
              kind: 'derived',
              sourceId: holes.id,
              op: {
                type: 'mirror',
                axis: { kind: 'line', origin: at(width / 2, 0), angleRad: Math.PI / 2 },
                glideMm: 0,
              },
            },
          };
          const plain = grainMark(resolved([outline], grainDeg));
          const sewn = resolved([outline, along, holes, ...(mirrored ? [copy] : [])], grainDeg);
          expect(sewn.features.every((entry) => entry.ok)).toBe(true);
          expect(grainMark(sewn)).toEqual(plain);
        },
      ),
    );
  });

  it('never moves for a stitch line its outline was grown from', () => {
    // *Stitch line + allowance*: the stitching is drawn and the edge follows it.
    const [line, holes] = stitched(polyline([at(0, 0), at(12, 0), at(12, 60), at(0, 60)], true));
    const grown: CutContour = {
      ...panel,
      source: {
        kind: 'derived',
        sourceId: line.id,
        op: { type: 'offset', distanceMm: 1.5, side: 'outward', run: { kind: 'whole' } },
      },
    };
    expect(grainMark(resolved([line, grown, holes], 0))).toEqual(
      grainMark(resolved([line, grown], 0)),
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

const rivet = (centre: Vec2, radius: number, i: number): HardwareHole => ({
  ...base(`rivet-${i}`, 'Rivet'),
  kind: 'hardware-hole',
  hardwareType: 'rivet',
  source: { kind: 'shape', shape: { type: 'circle', centre, radius } },
});

/** A drawn stitch line and its holes. */
function stitched(path: Path): [StitchLine, StitchHoleSet] {
  return [
    { ...base('stitch', 'Stitch line'), kind: 'stitch-line', source: { kind: 'path', path } },
    {
      ...base('holes', 'Stitch holes'),
      kind: 'stitch-hole-set',
      source: {
        kind: 'derived',
        sourceId: 'stitch',
        op: { type: 'stitch-holes', pitchMm: 3.85, mode: 'fit-whole', corners: 'hole-at-corner' },
      },
    },
  ];
}

function holeRow(path: Path, pitchMm: number, radiusMm: number): Feature[] {
  return [
    {
      ...base('row-line', 'Line'),
      kind: 'marking-line',
      purpose: 'alignment',
      source: { kind: 'path', path },
    },
    {
      ...base('row', 'Row of holes'),
      kind: 'hole-row',
      source: {
        kind: 'derived',
        sourceId: 'row-line',
        op: { type: 'hole-row', pitchMm, radiusMm },
      },
    },
  ];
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
