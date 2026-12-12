import type { FeatureId, Part, PartId } from '@leathercad/domain';
import { MatOps } from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  addPart,
  emptyDocument,
  flipFeatures,
  rectShape,
  rectanglePart,
  setPartGrain,
  transformFeatures,
  translateFeatures,
} from './commands.js';
import type { Document } from './document.js';

const STRAP = 'strap' as PartId;
const OUTLINE = 'outline' as FeatureId;

function withStrap(grainDeg?: number): Document {
  const part = rectanglePart(STRAP, OUTLINE, 'Strap', rectShape({ x: 0, y: 0 }, 200, 30));
  const added = addPart(part).apply(emptyDocument('proj'));
  return grainDeg === undefined ? added : setPartGrain(STRAP, grainDeg).apply(added);
}

const strap = (document: Document): Part =>
  document.project.parts.find((part) => part.id === STRAP)!;

const apart = (a: number, b: number): number => {
  const off = Math.abs((((a - b) % 180) + 180) % 180);
  return Math.min(off, 180 - off);
};

describe('a piece’s grain (9.22)', () => {
  it('is said in degrees, folded onto [0, 180): a grain has no head', () => {
    expect(strap(withStrap(30)).grainDeg).toBe(30);
    expect(strap(withStrap(210)).grainDeg).toBe(30);
    expect(strap(withStrap(-90)).grainDeg).toBe(90);
    expect(strap(withStrap(180)).grainDeg).toBe(0);
  });

  it('is quantised before it is stored (invariant 8)', () => {
    expect(strap(withStrap(12.345678912)).grainDeg).toBe(12.3457);
  });

  it('is unsaid again by clearing it, and absent rather than null', () => {
    const cleared = setPartGrain(STRAP, null).apply(withStrap(45));
    expect(strap(cleared)).not.toHaveProperty('grainDeg');
  });

  it('is one undo step, named for what it did', () => {
    expect(setPartGrain(STRAP, 45).label).toEqual({ action: 'set-grain' });
    expect(setPartGrain(STRAP, null).label).toEqual({ action: 'clear-grain' });
  });

  it('turns with the piece when the piece is turned on the board', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 180, maxExcluded: true, noNaN: true }),
        fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
        (grainDeg, turn) => {
          const before = withStrap(grainDeg);
          const after = transformFeatures(
            [OUTLINE],
            MatOps.fromRotationAround({ x: 100, y: 15 }, turn),
          ).apply(before);
          const expected = strap(before).grainDeg! + (turn * 180) / Math.PI;
          expect(apart(strap(after).grainDeg!, expected)).toBeLessThan(1e-3);
        },
      ),
    );
  });

  it('mirrors with the piece when the piece is flipped', () => {
    const flipped = flipFeatures([OUTLINE], 'horizontal').apply(withStrap(30));
    expect(strap(flipped).grainDeg).toBe(150);
  });

  it('stays as it was when the piece only moves', () => {
    const moved = translateFeatures([OUTLINE], { x: 10, y: -4 }).apply(withStrap(30));
    expect(strap(moved).grainDeg).toBe(30);
  });

  it('stays as it was when nothing in the piece is said', () => {
    const turned = transformFeatures([OUTLINE], MatOps.fromRotation(1)).apply(withStrap());
    expect(strap(turned)).not.toHaveProperty('grainDeg');
  });
});
