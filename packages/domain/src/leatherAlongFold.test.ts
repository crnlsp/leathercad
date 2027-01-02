import { EPS_LENGTH, EPS_POINT, QUANTUM_MM, approxEq, approxLte } from '@leathercad/core';
import {
  MatOps,
  PathOps,
  Shapes,
  Vec2Ops,
  arc,
  line,
  open,
  polyline,
  type Path,
  type Vec2,
} from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { APART_MM, goesThrough, leatherAlongFold } from './leatherAlongFold.js';
import type { Material } from './material.js';

const at = (x: number, y: number): Vec2 => ({ x, y });
const ring = (...points: Vec2[]): Path => polyline(points, true);
const crease = (...points: Vec2[]): Path => polyline(points, false);
const of = (outer: Path | null, ...holes: Path[]): Material => ({ outer, holes });
const widthOf = (material: Material, fold: Path) =>
  leatherAlongFold(material, fold)?.widthMm ?? null;

/** The bag's ring tab: 24 mm wide, folded half way along. */
const TAB = of(Shapes.rect(at(260, 200), 24, 40));

/** A belt's end, 38 mm wide, with the slot its buckle's tongue comes through. */
const SLOT = Shapes.rect(at(16.5, 62.5), 5, 25);
const BELT = of(Shapes.rect(at(0, 0), 38, 200), SLOT);

describe('how wide the leather is along a fold (9.39)', () => {
  it('is the leather’s, however far past it the fold is drawn', () => {
    expect(widthOf(TAB, crease(at(260, 220), at(284, 220)))).toBeCloseTo(24, 9);
    expect(widthOf(TAB, crease(at(250, 220), at(300, 220)))).toBeCloseTo(24, 9);
  });

  it('nor does a fold drawn short of an edge, or in two lengths, make it narrower', () => {
    expect(widthOf(TAB, crease(at(262, 220), at(270, 220)))).toBeCloseTo(24, 9);
    expect(widthOf(TAB, crease(at(255, 220), at(270, 220), at(290, 220)))).toBeCloseTo(24, 9);
  });

  it('says where it is measured, edge to edge', () => {
    const found = leatherAlongFold(TAB, crease(at(250, 220), at(300, 220)))!;
    expect(found.from.x).toBeCloseTo(260, 9);
    expect(found.to.x).toBeCloseTo(284, 9);
    expect([found.from.y, found.to.y]).toEqual([220, 220]);
  });

  it('is measured along a slanted crease, which is what lies on the ring', () => {
    const slanted = crease(at(250, 210), at(290, 250));
    expect(widthOf(of(Shapes.rect(at(260, 0), 24, 400)), slanted)).toBeCloseTo(24 * Math.SQRT2, 9);
  });

  it('is what a tapered tab has there, not at its widest', () => {
    const tapered = of(ring(at(0, 0), at(40, 0), at(30, 40), at(10, 40)));
    expect(widthOf(tapered, crease(at(-5, 20), at(45, 20)))).toBeCloseTo(30, 9);
  });

  it('is the chord of a rounded end', () => {
    // A strap 30 wide with a round end, folded 9 past the end's centre.
    const rounded = of(
      PathOps.closed([
        line(at(0, 0), at(30, 0)),
        line(at(30, 0), at(30, 50)),
        arc(at(15, 50), 15, 0, Math.PI),
        line(at(0, 50), at(0, 0)),
      ]),
    );
    expect(widthOf(rounded, crease(at(-5, 59), at(35, 59)))).toBeCloseTo(24, 9);
  });

  it('runs across a slot cut in the fold, since the strap goes round as one', () => {
    expect(widthOf(BELT, crease(at(-2, 75), at(40, 75)))).toBeCloseTo(38, 9);
  });

  it('is one side’s where the fold is drawn on one side of the slot', () => {
    expect(widthOf(BELT, crease(at(0, 75), at(16.5, 75)))).toBeCloseTo(16.5, 9);
    expect(widthOf(BELT, crease(at(21.5, 75), at(38, 75)))).toBeCloseTo(16.5, 9);
  });

  describe('where one crease is drawn as more than one fold', () => {
    const half = (from: number, to: number, y = 75) => crease(at(from, y), at(to, y));
    const [left, right] = [half(0, 16.5), half(21.5, 38)];
    const across = (material: Material, fold: Path, ...others: Path[]) =>
      leatherAlongFold(
        material,
        fold,
        others.map((path, i) => ({ id: `other-${i}`, path, isSameRingBefore: false })),
      )?.widthMm ?? null;

    it('is the whole strap’s, a half drawn either side of the slot', () => {
      expect(across(BELT, left, right)).toBeCloseTo(38, 9);
      expect(across(BELT, right, left)).toBeCloseTo(38, 9);
      expect(across(BELT, left, half(38, 21.5))).toBeCloseTo(38, 9);
    });

    it('goes on over as many slots as it is drawn past, and no further', () => {
      const slot = (x: number) => Shapes.rect(at(x, 50), 5, 50);
      const strap = of(Shapes.rect(at(0, 0), 80, 150), slot(20), slot(40), slot(60));
      const [first, second, third] = [half(0, 20), half(25, 40), half(45, 60)];
      expect(across(strap, first, second)).toBeCloseTo(40, 9);
      expect(across(strap, first, second, third)).toBeCloseTo(60, 9);
      expect(across(strap, first, third)).toBeCloseTo(20, 9);
      expect(across(strap, second, first, third)).toBeCloseTo(60, 9);
    });

    it('is not carried on by a fold on another line, nor past the piece’s own edge', () => {
      expect(across(BELT, left, half(21.5, 38, 80))).toBeCloseTo(16.5, 9);
      expect(across(BELT, left, crease(at(21.5, 75), at(38, 79)))).toBeCloseTo(16.5, 9);
      const arms = of(
        ring(
          ...[at(0, 0), at(38, 0), at(38, 100), at(21.5, 100), at(21.5, 50), at(16.5, 50)],
          ...[at(16.5, 100), at(0, 100)],
        ),
      );
      expect(across(arms, left, right)).toBeCloseTo(16.5, 9);
    });
  });

  it('is the strip’s between two slits', () => {
    const slit = (x: number) => crease(at(x, 50), at(x, 100));
    const material = of(Shapes.rect(at(0, 0), 60, 150), slit(20), slit(35));
    expect(widthOf(material, crease(at(20, 75), at(35, 75)))).toBeCloseTo(15, 9);
    expect(widthOf(material, crease(at(0, 75), at(60, 75)))).toBeCloseTo(60, 9);
  });

  it('is a tab’s own at its foot, where the piece behind it is wider', () => {
    const body = of(
      ring(
        ...[at(0, 0), at(100, 0), at(100, 50), at(62, 50), at(62, 80), at(38, 80), at(38, 50)],
        at(0, 50),
      ),
    );
    expect(widthOf(body, crease(at(38, 50), at(62, 50)))).toBeCloseTo(24, 9);
    // Drawn along the whole edge: still only the tab folds.
    expect(widthOf(body, crease(at(0, 50), at(100, 50)))).toBeCloseTo(24, 9);
  });

  it('is from the first edge to the last where one fold is drawn over two arms', () => {
    const arms = of(
      ring(
        ...[at(0, 0), at(70, 0), at(70, 60), at(50, 60), at(50, 20), at(20, 20), at(20, 60)],
        at(0, 60),
      ),
    );
    expect(widthOf(arms, crease(at(-2, 40), at(72, 40)))).toBeCloseTo(70, 9);
    expect(widthOf(arms, crease(at(-2, 40), at(22, 40)))).toBeCloseTo(20, 9);
    expect(widthOf(arms, crease(at(48, 40), at(72, 40)))).toBeCloseTo(20, 9);
  });

  it('runs past a slot whose own edge is on the fold', () => {
    expect(widthOf(BELT, crease(at(0, 62.5), at(38, 62.5)))).toBeCloseTo(38, 9);
  });

  it('ends at a corner the fold all but touches', () => {
    // Found by the nightly run: the corner is 8e-6 mm off the fold, which would
    // cut the side beside it 1e-6 mm further on.
    const corner = at(29.877876430563134, 37.4);
    const piece = of(ring(at(34.5, 0), corner, at(28.26074552797022, 42.90351743905824)));
    const fold = crease(at(-51.1, 37.4), at(100, 37.4 - 151.1e-7));
    expect(Math.abs((leatherAlongFold(piece, fold)?.to.x ?? 0) - corner.x)).toBeLessThan(EPS_POINT);
  });

  it('is not said where no leather folds: off the piece, or along its edge', () => {
    expect(widthOf(TAB, crease(at(250, 300), at(300, 300)))).toBeNull();
    expect(widthOf(TAB, crease(at(260, 240), at(284, 240)))).toBeNull();
    // In line with the tab, but drawn beside it.
    expect(widthOf(TAB, crease(at(290, 220), at(320, 220)))).toBeNull();
    // In the slot alone.
    expect(widthOf(BELT, crease(at(17, 75), at(21, 75)))).toBeNull();
  });

  it('is not said of a fold that is bent or curved, nor of a piece with no closed outline', () => {
    const across = crease(at(260, 220), at(284, 220));
    expect(widthOf(TAB, crease(at(250, 220), at(270, 220), at(290, 225)))).toBeNull();
    expect(widthOf(TAB, open([arc(at(272, 100), 120, 0.5, 2)]))).toBeNull();
    expect(widthOf(of(null), across)).toBeNull();
    expect(
      widthOf(of(crease(at(260, 200), at(284, 200), at(284, 240), at(260, 240))), across),
    ).toBeNull();
  });

  describe('properties', () => {
    const mm = (min: number, max: number) =>
      fc.integer({ min: min * 10, max: max * 10 }).map((n) => n / 10);
    const angle = fc.oneof(
      fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
      // A hair either side of level: under EPS_ANGLE, about it, and over.
      fc.constantFrom(0, 1e-10, -1e-10, 1e-9, -1e-9, 1e-7, -1e-7, Math.PI / 2 - 1e-10),
    );

    /** A convex piece round the origin: points on an oval, in order. */
    const convex = fc
      .tuple(
        fc.uniqueArray(fc.integer({ min: 0, max: 71 }), { minLength: 3, maxLength: 9 }),
        mm(20, 80),
        mm(20, 80),
      )
      .map(([steps, rx, ry]) =>
        steps
          .sort((a, b) => a - b)
          .map((step) =>
            at(rx * Math.cos((step * Math.PI) / 36), ry * Math.sin((step * Math.PI) / 36)),
          ),
      );

    /** Where a line enters and leaves a convex polygon, by clipping it to each side in turn. */
    function clipped(points: readonly Vec2[], through: Vec2, along: Vec2) {
      let [from, to] = [-Infinity, Infinity];
      points.forEach((a, i) => {
        const b = points[(i + 1) % points.length]!;
        const side = Vec2Ops.sub(b, a);
        // Counter-clockwise, so the inside is on each side's left.
        const start = Vec2Ops.cross(side, Vec2Ops.sub(through, a));
        const slope = Vec2Ops.cross(side, along);
        if (Math.abs(slope) < 1e-9) {
          if (start < 0) to = -Infinity;
        } else if (slope > 0) from = Math.max(from, -start / slope);
        else to = Math.min(to, -start / slope);
      });
      return { from, to };
    }

    it('is the part of the line inside a convex piece', () => {
      fc.assert(
        fc.property(convex, mm(-60, 60), mm(-60, 60), angle, (points, x, y, turn) => {
          const along = at(Math.cos(turn), Math.sin(turn));
          const { from, to } = clipped(points, at(x, y), along);
          const inside = Math.max(0, to - from);
          fc.pre(inside === 0 || inside > 0.01);
          // Along one of its own sides nothing turns, which has an example above.
          const off = points.map((p) => Vec2Ops.cross(along, Vec2Ops.sub(p, at(x, y))));
          fc.pre(
            off.every(
              (mm, i) => Math.max(Math.abs(mm), Math.abs(off[(i + 1) % off.length]!)) > 0.01,
            ),
          );
          const reach = Vec2Ops.scale(along, 400);
          const fold = crease(Vec2Ops.sub(at(x, y), reach), Vec2Ops.add(at(x, y), reach));
          const width = widthOf(of(ring(...points)), fold);
          if (inside === 0) {
            expect(width).toBeNull();
            return;
          }
          const movedBy = (mm: number) =>
            clipped(points, Vec2Ops.add(at(x, y), Vec2Ops.scale(Vec2Ops.perp(along), mm)), along);
          // Not a sliver, where moving it by what counts as on the fold takes
          // the leather away.
          for (const moved of [movedBy(-APART_MM), movedBy(APART_MM)]) {
            fc.pre(moved.from - from < inside / 10 && to - moved.to < inside / 10);
          }
          // A corner that close is on the fold, and its leather ends there: so
          // each end is where the line has it, or would, moved to that corner.
          const ends = [0, ...off.filter((mm) => Math.abs(mm) <= APART_MM)].map(movedBy);
          const froms = ends.map((each) => each.from);
          const tos = ends.map((each) => each.to);
          expect(width).toBeGreaterThan(Math.min(...tos) - Math.max(...froms) - 1e-6);
          expect(width).toBeLessThan(Math.max(...tos) - Math.min(...froms) + 1e-6);
        }),
      );
    });

    /** The belt's end and a fold across it: anywhere, at any slant, drawn from anywhere to anywhere. */
    const folded = fc.record({
      y: mm(5, 195),
      slant: mm(-20, 20),
      from: mm(-20, 37),
      length: mm(0.5, 60),
    });
    const foldOf = ({
      y,
      slant,
      from,
      length,
    }: {
      y: number;
      slant: number;
      from: number;
      length: number;
    }) => {
      const on = (x: number) => at(x, y + (slant * x) / 38);
      return crease(on(from), on(from + length));
    };

    it('does not change when the piece is moved, turned or mirrored', () => {
      fc.assert(
        fc.property(
          folded,
          angle,
          mm(-500, 500),
          mm(-500, 500),
          fc.boolean(),
          (f, turn, dx, dy, over) => {
            const turned = MatOps.compose(
              MatOps.fromTranslation(at(dx, dy)),
              MatOps.fromRotation(turn),
            );
            const m = over ? MatOps.compose(turned, MatOps.fromScale(-1, 1)) : turned;
            const away = (path: Path) => PathOps.transform(path, m);
            const home = widthOf(BELT, foldOf(f));
            const there = widthOf(of(away(BELT.outer!), away(SLOT)), away(foldOf(f)));
            expect(there === null).toBe(home === null);
            expect(approxEq(there ?? 0, home ?? 0, 1e-6)).toBe(true);
          },
        ),
      );
    });

    it('a tab folded at its foot is its own width, every point rounded to the grid and the piece turned', () => {
      const foot = [at(38, 50), at(62, 50)];
      const body = [at(0, 0), at(100, 0), at(100, 50), foot[1]!, at(62, 80), at(38, 80), foot[0]!];
      const onGrid = fc.integer({ min: -1, max: 1 }).map((n) => (n * QUANTUM_MM) / 2);
      const off = fc.array(fc.tuple(onGrid, onGrid), { minLength: 10, maxLength: 10 });
      fc.assert(
        fc.property(off, angle, (offs, turn) => {
          const m = MatOps.fromRotationAround(at(200, -70), turn);
          const [a, b, ...rest] = [...foot, ...body, at(0, 50)].map((p, i) =>
            MatOps.apply(m, Vec2Ops.add(p, at(...offs[i]!))),
          );
          const width = widthOf(of(ring(...rest)), crease(a!, b!))!;
          expect(approxEq(width, 24, 4 * QUANTUM_MM)).toBe(true);
        }),
      );
    });

    it('level goes through, however the piece was turned, and a hundredth over does not', () => {
      fc.assert(
        fc.property(mm(5, 100), angle, mm(-300, 300), (width, turn, dx) => {
          const m = MatOps.compose(MatOps.fromRotation(turn), MatOps.fromTranslation(at(dx, 40)));
          const [strap, fold] = [Shapes.rect(at(0, 0), width, 80), crease(at(-3, 30), at(110, 30))];
          const measured = widthOf(of(PathOps.transform(strap, m)), PathOps.transform(fold, m))!;
          expect(goesThrough(measured, width)).toBe(true);
          expect(goesThrough(measured, width - 0.01)).toBe(false);
        }),
      );
    });

    it('is the same drawn the other way, and never wider than the piece is long', () => {
      fc.assert(
        fc.property(folded, (f) => {
          const fold = foldOf(f);
          const [first] = fold.segments;
          const back = first?.kind === 'line' ? crease(first.b, first.a) : fold;
          const width = widthOf(BELT, fold);
          expect(approxEq(widthOf(BELT, back) ?? 0, width ?? 0, EPS_LENGTH)).toBe(true);
          expect(approxLte(width ?? 0, Math.hypot(38, 200))).toBe(true);
        }),
      );
    });

    it('drawn longer it is never less: more of the piece can only be added', () => {
      fc.assert(
        fc.property(folded, mm(0, 30), mm(0, 30), (f, before, after) => {
          const longer = { ...f, from: f.from - before, length: f.length + before + after };
          const width = widthOf(BELT, foldOf(f)) ?? 0;
          expect(approxLte(width, widthOf(BELT, foldOf(longer)) ?? 0, EPS_LENGTH)).toBe(true);
        }),
      );
    });

    it('is the whole strap’s from either half, wherever the slot is cut and the piece lies', () => {
      fc.assert(
        fc.property(mm(1, 30), mm(1, 6), angle, (from, wide, turn) => {
          const m = MatOps.fromRotationAround(at(-90, 45), turn);
          const away = (path: Path) => PathOps.transform(path, m);
          const strap = of(away(BELT.outer!), away(Shapes.rect(at(from, 60), wide, 30)));
          const halves = [
            away(crease(at(0, 75), at(from, 75))),
            away(crease(at(38, 75), at(from + wide, 75))),
          ] as const;
          for (const [one, other] of [halves, [halves[1], halves[0]] as const]) {
            const width = leatherAlongFold(strap, one, [
              { id: 'other', path: other, isSameRingBefore: false },
            ])!.widthMm;
            expect(approxEq(width, 38, 1e-6)).toBe(true);
          }
        }),
      );
    });

    it('a slot inside the leather takes nothing from a fold drawn right across', () => {
      fc.assert(
        fc.property(mm(5, 195), mm(-20, 20), (y, slant) => {
          const fold = foldOf({ y, slant, from: -10, length: 60 });
          const whole = widthOf(of(BELT.outer), fold);
          expect(approxEq(widthOf(BELT, fold)!, whole!, EPS_LENGTH)).toBe(true);
        }),
      );
    });
  });
});
