import { EPS_LENGTH, approxEq } from '@leathercad/core';
import { PathOps, arc, open, polyline, uniformRadii } from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  DEFAULT_SETTINGS,
  type CutContour,
  type FoldLine,
  type FoldNesting,
  type Part,
  type Project,
} from './feature.js';
import { foldAllowance, foldAllowanceMm } from './foldAllowance.js';

/** Leather as makers use it, from a skived lining to a belt, on the storage grid. */
const thickness = fc.integer({ min: 1_000, max: 60_000 }).map((n) => n / 10_000);
/** What lies between the layers: nothing, to a fat stack of cards. */
const between = fc.integer({ min: 0, max: 200_000 }).map((n) => n / 10_000);

/** How long a layer's neutral axis is round half a turn, as geometry measures it. */
const halfTurn = (radius: number): number =>
  PathOps.length(open([arc({ x: 0, y: 0 }, radius, 0, Math.PI)]));

describe('what a fold’s outer layer needs over its inner one (9.1a, E2)', () => {
  it('is how much longer the outer’s neutral axis is than the inner’s, round any bend', () => {
    fc.assert(
      fc.property(
        thickness,
        thickness,
        between,
        fc.double({ min: 0, max: 20, noNaN: true }),
        (outerMm, innerMm, betweenMm, insideRadius) => {
          // Layer on layer out from the inside of the bend, which cancels out.
          const inner = insideRadius + innerMm / 2;
          const outer = insideRadius + innerMm + betweenMm + outerMm / 2;
          expect(
            approxEq(
              foldAllowanceMm({ outerMm, innerMm, betweenMm }),
              halfTurn(outer) - halfTurn(inner),
              EPS_LENGTH,
            ),
          ).toBe(true);
        },
      ),
    );
  });

  it('grows by π for each millimetre put between, and by π/2 for each of either layer', () => {
    fc.assert(
      fc.property(thickness, thickness, between, between, (outerMm, innerMm, betweenMm, more) => {
        const from = foldAllowanceMm({ outerMm, innerMm, betweenMm });
        const grown = (change: object) =>
          foldAllowanceMm({ outerMm, innerMm, betweenMm, ...change }) - from;
        expect(approxEq(grown({ betweenMm: betweenMm + more }), Math.PI * more, EPS_LENGTH)).toBe(
          true,
        );
        for (const change of [{ outerMm: outerMm + more }, { innerMm: innerMm + more }]) {
          expect(approxEq(grown(change), (Math.PI * more) / 2, EPS_LENGTH)).toBe(true);
        }
      }),
    );
  });

  it('gives the figures makers publish', () => {
    // EasyPatt's bifold: 223 mm at 1.2 mm round 220 mm at 0.8 mm, nothing between.
    expect(foldAllowanceMm({ outerMm: 1.2, innerMm: 0.8, betweenMm: 0 })).toBeCloseTo(3.14, 2);
    // A pattern calculator's π × thickness a fold: two layers alike.
    fc.assert(
      fc.property(thickness, (mm) => {
        const alike = foldAllowanceMm({ outerMm: mm, innerMm: mm, betweenMm: 0 });
        expect(approxEq(alike, Math.PI * mm, EPS_LENGTH)).toBe(true);
      }),
    );
    // About 15 mm to close full: the same shells round 3.8 mm of notes.
    expect(foldAllowanceMm({ outerMm: 1.2, innerMm: 0.8, betweenMm: 3.8 })).toBeCloseTo(15.08, 2);
  });

  it('refuses leather with no thickness, and less than nothing between', () => {
    const good = { outerMm: 1.2, innerMm: 0.8, betweenMm: 0 };
    for (const bad of [0, -1, NaN, Infinity]) {
      expect(() => foldAllowanceMm({ ...good, outerMm: bad })).toThrow(RangeError);
      expect(() => foldAllowanceMm({ ...good, innerMm: bad })).toThrow(RangeError);
    }
    for (const bad of [-0.1, NaN, Infinity]) {
      expect(() => foldAllowanceMm({ ...good, betweenMm: bad })).toThrow(
        `betweenMm must be zero or more, received ${bad}`,
      );
    }
  });
});

const outline = (id: string): CutContour => ({
  id: `${id}-cut`,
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
      width: 220,
      height: 90,
      radii: uniformRadii(4),
      rotation: 0,
    },
  },
});

const fold = (nesting?: FoldNesting): FoldLine => ({
  id: 'fold',
  kind: 'fold-line',
  direction: 'valley',
  name: 'Fold',
  visible: true,
  locked: false,
  source: {
    kind: 'path',
    path: polyline(
      [
        { x: 110, y: 0 },
        { x: 110, y: 90 },
      ],
      false,
    ),
  },
  ...(nesting === undefined ? {} : { nesting }),
});

/** A shell with the fold, and a lining: what each says of its thickness. */
function wallet(shellMm?: number, liningMm?: number, nesting?: FoldNesting): Project {
  const piece = (id: string, mm: number | undefined, features: Part['features']): Part => ({
    id,
    name: id,
    quantity: 1,
    ...(mm === undefined ? {} : { leatherThicknessMm: mm }),
    features,
  });
  return {
    id: 'wallet',
    name: 'Wallet',
    settings: DEFAULT_SETTINGS,
    parts: [
      piece('shell', shellMm, [outline('shell'), fold(nesting)]),
      piece('lining', liningMm, [outline('lining')]),
    ],
  };
}

const round: FoldNesting = { layer: 'outer', otherPartId: 'lining', betweenMm: 0 };

describe('a fold’s reading (9.1a)', () => {
  it('reads each piece’s own thickness and what the fold says lies between', () => {
    fc.assert(
      fc.property(thickness, thickness, between, (outerMm, innerMm, betweenMm) => {
        const project = wallet(outerMm, innerMm, { ...round, betweenMm });
        expect(foldAllowance(project, 'fold')).toEqual({
          kind: 'reading',
          allowanceMm: foldAllowanceMm({ outerMm, innerMm, betweenMm }),
          outer: project.parts[0],
          inner: project.parts[1],
        });
      }),
    );
  });

  it('is the same leather whichever piece the fold is on: only which is longer changes', () => {
    const outside = foldAllowance(wallet(1.2, 0.8, round), 'fold');
    const inside = foldAllowance(wallet(0.8, 1.2, { ...round, layer: 'inner' }), 'fold');
    expect(outside).toMatchObject({ outer: { id: 'shell' }, inner: { id: 'lining' } });
    expect(inside).toMatchObject({ outer: { id: 'lining' }, inner: { id: 'shell' } });
    expect(inside).toMatchObject({
      allowanceMm: foldAllowanceMm({ outerMm: 1.2, innerMm: 0.8, betweenMm: 0 }),
    });
  });

  it('reads nothing where the fold does not say what it folds with', () => {
    expect(foldAllowance(wallet(1.2, 0.8), 'fold')).toEqual({ kind: 'not-said' });
  });

  it('names the pieces whose thickness is not said, rather than guessing one', () => {
    const unsaid = (project: Project) => {
      const read = foldAllowance(project, 'fold');
      return read?.kind === 'thickness-not-said' ? read.parts.map((part) => part.id) : read;
    };
    expect(unsaid(wallet(undefined, 0.8, round))).toEqual(['shell']);
    expect(unsaid(wallet(1.2, undefined, round))).toEqual(['lining']);
    expect(unsaid(wallet(undefined, undefined, round))).toEqual(['shell', 'lining']);
  });

  it('says the other piece is gone, once it is deleted or is the fold’s own', () => {
    const whole = wallet(1.2, 0.8, round);
    const alone = { ...whole, parts: whole.parts.slice(0, 1) };
    expect(foldAllowance(alone, 'fold')).toEqual({ kind: 'other-piece-gone' });
    const itself = wallet(1.2, 0.8, { ...round, otherPartId: 'shell' });
    expect(foldAllowance(itself, 'fold')).toEqual({ kind: 'other-piece-gone' });
  });

  it('is null for anything that is not a fold of the project', () => {
    expect(foldAllowance(wallet(1.2, 0.8, round), 'shell-cut')).toBeNull();
    expect(foldAllowance(wallet(1.2, 0.8, round), 'nowhere')).toBeNull();
  });
});
