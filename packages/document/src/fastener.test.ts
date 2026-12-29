import { COORDINATE_LIMIT_MM } from '@leathercad/core';
import {
  diagnose,
  evaluate,
  findFeature,
  hardwareOriginals,
  isPunched,
  problemKey,
  productionSummary,
  punchRadius,
  type Fastener,
  type HardwareHole,
} from '@leathercad/domain';
import { MatOps, PathOps } from '@leathercad/geometry';
import fc from 'fast-check';
import { beforeEach, describe, expect, it } from 'vitest';

import { acceptWarning } from './accepted.js';
import {
  addFeature,
  addFoldLine,
  addHardwareHole,
  addHoleRow,
  addMarkingLine,
  addPart,
  circleShape,
  deleteFeatures,
  emptyDocument,
  mirrorAcrossFold,
  mirrorAxisFor,
  mirrorFeatures,
  rectShape,
  renameFeature,
  scaleFeatures,
  setCountedElsewhere,
  setDerivation,
  setFastener,
  setFeatureLocked,
  setHardwareType,
  setShape,
  setSource,
  shapePart,
  takeHardware,
  transformFeatures,
} from './commands.js';
import { copyFeatures, copyPieces, pasteFeatures, pastePieces } from './pieces.js';
import { DocumentStore } from './store.js';

const LINE_24: Fastener = { name: 'Line 24 snap', widthMm: 14.3 };
const line = (a: [number, number], b: [number, number]) =>
  ({
    kind: 'path',
    path: PathOps.polyline(
      [
        { x: a[0], y: a[1] },
        { x: b[0], y: b[1] },
      ],
      false,
    ),
  }) as const;

let store: DocumentStore;
beforeEach(() => {
  store = new DocumentStore(emptyDocument('p'));
  store.dispatch(addPart(shapePart('flap', 'cut', 'Flap', rectShape({ x: 0, y: 0 }, 100, 60))));
  store.dispatch(addFoldLine('flap', 'fold', line([50, 0], [50, 60])));
  store.dispatch(addHardwareHole('flap', 'hole', { x: 20, y: 30 }, 2));
  store.dispatch(addMarkingLine('flap', 'mark', line([10, 10], [90, 10])));
  store.dispatch(addHoleRow('flap', 'row', 'mark'));
});

const feature = (id: string) => findFeature(store.getState().document.project, id)!.feature;
const nameOf = (id: string) => feature(id).name;
/** What the hole is for, as everything reads it. */
const hardwareOf = (id: string) => {
  const at = feature(id);
  if (!isPunched(at)) throw new Error(`${id} is no hole`);
  return hardwareOriginals(store.getState().document.project)(at);
};

describe('setFastener (9.3a)', () => {
  it('says what a hole and a row are for, quantised, as one step each', () => {
    store.dispatch(setFastener('hole', { name: 'Line 24\tsnap', widthMm: 14.300_04 }));
    store.dispatch(setFastener('row', { name: 'Rivet 9 mm', widthMm: 9 }));
    expect(feature('hole')).toMatchObject({ fastener: LINE_24 });
    expect(feature('row')).toMatchObject({ fastener: { name: 'Rivet 9 mm', widthMm: 9 } });
    expect(store.getState().undoLabel).toEqual({ action: 'change-fastener' });

    store.undo();
    expect(feature('row')).not.toHaveProperty('fastener');
    expect(feature('hole')).toMatchObject({ fastener: LINE_24 });
  });

  it('unsays it whole, leaving no key behind', () => {
    store.dispatch(setFastener('hole', LINE_24));
    store.dispatch(setFastener('hole', undefined));
    expect(feature('hole')).not.toHaveProperty('fastener');
  });

  it('throws for a width narrower than the hole, no width, and no name', () => {
    const before = store.getState().document;
    expect(() => store.dispatch(setFastener('hole', { name: 'Snap', widthMm: 3.9 }))).toThrow(
      RangeError,
    );
    expect(() => store.dispatch(setFastener('row', { name: 'Rivet', widthMm: 3.9 }))).toThrow(
      /3\.9/,
    );
    for (const widthMm of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => setFastener('hole', { name: 'Snap', widthMm })).toThrow(RangeError);
    }
    expect(() => setFastener('hole', { name: ' \n', widthMm: 9 })).toThrow(RangeError);
    expect(store.getState().document).toBe(before);
    // As wide as the hole is wide enough.
    store.dispatch(setFastener('hole', { name: 'Tube', widthMm: 4 }));
    expect(feature('hole')).toMatchObject({ fastener: { widthMm: 4 } });
  });

  it('throws for a width no file can hold', () => {
    const at = (widthMm: number) => setFastener('hole', { name: 'Snap', widthMm });
    expect(() => at(COORDINATE_LIMIT_MM)).not.toThrow();
    expect(() => at(COORDINATE_LIMIT_MM + 1)).toThrow(RangeError);
    // Nothing, once stored to the quantum.
    expect(() => at(0.000_01)).toThrow(RangeError);
  });

  it('keeps a field it does not know', () => {
    const newer = { ...LINE_24, zPostMm: 6 };
    store.dispatch(setFastener('hole', newer));
    expect(feature('hole')).toHaveProperty('fastener', newer);
  });

  it('is no edit when it says what is said already', () => {
    store.dispatch(setFastener('hole', LINE_24));
    const before = store.getState().document;
    store.dispatch(setFastener('hole', { ...LINE_24 }));
    store.dispatch(setHardwareType('hole', 'rivet'));
    store.dispatch(setFastener('row', undefined));
    expect(store.getState().document).toBe(before);
    // A field only a newer build knows is something said.
    store.dispatch(setFastener('hole', { ...LINE_24, zPostMm: 6 } as Fastener));
    expect(store.getState().document).not.toBe(before);
  });

  it('changes nothing on a locked hole, or on what is no hole', () => {
    store.dispatch(setFeatureLocked(['hole'], true));
    const before = store.getState().document;
    store.dispatch(setFastener('hole', LINE_24));
    store.dispatch(setFastener('cut', LINE_24));
    store.dispatch(setFastener('gone', LINE_24));
    expect(store.getState().document).toBe(before);
  });

  it('scaling a piece keeps its hardware’s width', () => {
    store.dispatch(setFastener('hole', LINE_24));
    store.dispatch(setFastener('row', { name: 'Rivet 9 mm', widthMm: 9 }));
    store.dispatch(scaleFeatures(['cut'], { pivot: { x: 0, y: 0 }, factors: { x: 2, y: 2 } }));
    expect(feature('hole')).toMatchObject({
      fastener: LINE_24,
      source: { shape: { centre: { x: 40, y: 60 }, radius: 2 } },
    });
    expect(feature('row')).toMatchObject({ fastener: { widthMm: 9 } });
  });

  it('refuses a hole wider than the hardware it is said to be for', () => {
    store.dispatch(setFastener('hole', LINE_24));
    store.dispatch(setFastener('row', { name: 'Rivet 9 mm', widthMm: 9 }));
    const before = store.getState().document;
    store.dispatch(setShape('hole', circleShape({ x: 20, y: 30 }, 7.2)));
    store.dispatch(setDerivation('row', { type: 'hole-row', pitchMm: 25, radiusMm: 4.6 }));
    expect(store.getState().document).toBe(before);

    store.dispatch(setShape('hole', circleShape({ x: 20, y: 30 }, 7.15)));
    store.dispatch(setDerivation('row', { type: 'hole-row', pitchMm: 25, radiusMm: 4.5 }));
    expect(feature('hole')).toMatchObject({ source: { shape: { radius: 7.15 } } });
    expect(feature('row')).toMatchObject({ source: { op: { radiusMm: 4.5 } } });
  });
});

describe('a hole a file says is wider than its hardware', () => {
  // `file-format.md` §4.1m: such a file opens. What it says is still the maker's
  // to edit; only a new width or a new size is held to the rule.
  const narrow = { name: 'Rivet', widthMm: 1 };
  beforeEach(() => {
    const { project } = store.getState().document;
    store.reset({
      project: {
        ...project,
        parts: project.parts.map((part) => ({
          ...part,
          features: part.features.map((f) => (isPunched(f) ? { ...f, fastener: narrow } : f)),
        })),
      },
    });
  });

  it('takes a new pitch, and not a new size the hardware falls through', () => {
    store.dispatch(setDerivation('row', { type: 'hole-row', pitchMm: 20, radiusMm: 2 }));
    expect(feature('row')).toMatchObject({ source: { op: { pitchMm: 20, radiusMm: 2 } } });
    store.dispatch(setDerivation('row', { type: 'hole-row', pitchMm: 20, radiusMm: 3 }));
    expect(feature('row')).toMatchObject({ source: { op: { radiusMm: 2 } } });
  });

  it('takes a new place, and not a new size the hardware falls through', () => {
    store.dispatch(setShape('hole', circleShape({ x: 25, y: 30 }, 2)));
    expect(feature('hole')).toMatchObject({ source: { shape: { centre: { x: 25 }, radius: 2 } } });
    store.dispatch(setShape('hole', circleShape({ x: 25, y: 30 }, 3)));
    expect(feature('hole')).toMatchObject({ source: { shape: { radius: 2 } } });
  });

  it('takes a new name for the hardware, and not another width that is too narrow', () => {
    store.dispatch(setFastener('hole', { ...narrow, name: 'Concho' }));
    expect(feature('hole')).toMatchObject({ fastener: { name: 'Concho', widthMm: 1 } });
    expect(() => store.dispatch(setFastener('hole', { ...narrow, widthMm: 2 }))).toThrow(
      RangeError,
    );
  });
});

it('an accepted warning stays accepted when its hole says its hardware', () => {
  store.dispatch(addHardwareHole('flap', 'edge', { x: 20, y: 2.5 }, 2));
  const near = () =>
    diagnose(store.getState().document.project).find(
      (d) => d.problem.code === 'HOLE_TOO_CLOSE_TO_EDGE',
    )!;
  store.dispatch(acceptWarning(problemKey(near().problem)));
  expect(near().accepted).toBe(true);
  store.dispatch(setFastener('edge', LINE_24));
  expect(near()).toMatchObject({ accepted: true, problem: { facts: { featureId: 'edge' } } });
});

describe('a hole’s name (H9)', () => {
  it('changing the type renames "Rivet 4 mm", and not "Strap rivet"', () => {
    store.dispatch(setHardwareType('hole', 'stud'));
    expect(nameOf('hole')).toBe('Stud 4 mm');
    store.undo();
    expect(nameOf('hole')).toBe('Rivet 4 mm');

    store.dispatch(renameFeature('hole', 'Strap rivet'));
    store.dispatch(setHardwareType('hole', 'stud'));
    store.dispatch(setFastener('hole', LINE_24));
    store.dispatch(setShape('hole', circleShape({ x: 20, y: 30 }, 1.5)));
    expect(nameOf('hole')).toBe('Strap rivet');
  });

  it('stays when it only begins as the given one does', () => {
    store.dispatch(renameFeature('hole', 'Rivet 4 mm by the strap'));
    store.dispatch(setHardwareType('hole', 'stud'));
    store.dispatch(setFastener('hole', LINE_24));
    expect(nameOf('hole')).toBe('Rivet 4 mm by the strap');
  });

  it('follows the size, and stays when only the place changes', () => {
    store.dispatch(setShape('hole', circleShape({ x: 25, y: 30 }, 2)));
    expect(nameOf('hole')).toBe('Rivet 4 mm');
    store.dispatch(setShape('hole', circleShape({ x: 25, y: 30 }, 1.25)));
    expect(nameOf('hole')).toBe('Rivet 2.5 mm');
  });

  it('follows a hole scaled by itself, and stays when its piece is', () => {
    store.dispatch(mirrorAcrossFold(['hole'], ['pair'], 'fold'));
    const twice = { pivot: { x: 0, y: 0 }, factors: { x: 2, y: 2 } };
    store.dispatch(scaleFeatures(['cut'], twice));
    expect(nameOf('hole')).toBe('Rivet 4 mm');
    store.dispatch(scaleFeatures(['hole'], twice));
    expect(nameOf('hole')).toBe('Rivet 8 mm');
    expect(nameOf('pair')).toBe('Rivet 8 mm mirrored');
  });

  it('is the hardware’s own while it is said, and the hole’s again once it is not', () => {
    store.dispatch(setFastener('hole', LINE_24));
    expect(nameOf('hole')).toBe('Line 24 snap');
    store.dispatch(setHardwareType('hole', 'snap'));
    expect(nameOf('hole')).toBe('Line 24 snap');
    store.dispatch(setFastener('hole', undefined));
    expect(nameOf('hole')).toBe('Snap 4 mm');
  });

  it('says a row is one, and what it is a row of', () => {
    store.dispatch(setFastener('row', { name: 'Rivet 9 mm', widthMm: 9 }));
    expect(nameOf('row')).toBe('Row of holes (Rivet 9 mm)');
    store.dispatch(setFastener('row', undefined));
    expect(nameOf('row')).toBe('Row of holes');
  });

  it('never changes one the maker typed, whatever is done to the hole', () => {
    const step = fc.oneof(
      fc.constantFrom('rivet', 'snap', 'stud', 'other').map((type) => () => {
        store.dispatch(setHardwareType('hole', type as 'rivet'));
      }),
      fc.option(fc.integer({ min: 10, max: 30 }), { nil: undefined }).map((widthMm) => () => {
        store.dispatch(
          setFastener('hole', widthMm === undefined ? undefined : { name: 'Snap', widthMm }),
        );
      }),
      fc.integer({ min: 1, max: 4 }).map((radius) => () => {
        store.dispatch(setShape('hole', circleShape({ x: 20, y: 30 }, radius)));
      }),
    );
    fc.assert(
      fc.property(fc.array(step, { maxLength: 6 }), fc.boolean(), (steps, typed) => {
        store.dispatch(renameFeature('hole', typed ? 'Mine' : 'Rivet 4 mm'));
        store.dispatch(setFastener('hole', undefined));
        store.dispatch(setHardwareType('hole', 'rivet'));
        store.dispatch(setShape('hole', circleShape({ x: 20, y: 30 }, 2)));
        store.dispatch(renameFeature('hole', typed ? 'Mine' : 'Rivet 4 mm'));
        for (const act of steps) act();
        if (typed) {
          expect(nameOf('hole')).toBe('Mine');
        } else {
          // One given is what a new hole made the same would be given.
          const at = feature('hole');
          if (at.kind !== 'hardware-hole' || at.source.kind !== 'shape') throw new Error('a hole');
          const { shape } = at.source;
          const radius = shape.type === 'circle' ? shape.radius : 0;
          const made = addHardwareHole('flap', 'x', { x: 0, y: 0 }, radius, at.hardwareType);
          expect(nameOf('hole')).toBe(at.fastener?.name ?? made.label.name);
        }
      }),
    );
  });
});

describe('a mirrored hole reads its original’s hardware', () => {
  beforeEach(() => {
    store.dispatch(setFastener('hole', LINE_24));
    store.dispatch(mirrorAcrossFold(['hole', 'row'], ['pair', 'row-pair'], 'fold'));
  });

  it('and holds none of its own', () => {
    expect(feature('pair')).not.toHaveProperty('fastener');
    expect(hardwareOf('pair').fastener).toEqual(LINE_24);
    expect(nameOf('pair')).toBe('Line 24 snap mirrored');
  });

  it('so its name and type change with its original’s', () => {
    store.dispatch(setFastener('hole', { name: 'Line 20 snap', widthMm: 11.1 }));
    expect(nameOf('pair')).toBe('Line 20 snap mirrored');
    store.dispatch(setHardwareType('hole', 'snap'));
    store.dispatch(setFastener('hole', undefined));
    expect(nameOf('pair')).toBe('Snap 4 mm mirrored');
    expect(hardwareOf('pair')).toMatchObject({ hardwareType: 'snap' });
    store.dispatch(setShape('hole', circleShape({ x: 20, y: 30 }, 1.5)));
    expect(nameOf('pair')).toBe('Snap 3 mm mirrored');

    // Locked, it is still the other half of the pair, as its place is.
    store.dispatch(setFeatureLocked(['pair'], true));
    store.dispatch(setHardwareType('hole', 'rivet'));
    expect(nameOf('pair')).toBe('Rivet 3 mm mirrored');
  });

  it('but keeps a name the maker typed', () => {
    store.dispatch(renameFeature('pair', 'Back of the snap'));
    store.dispatch(setFastener('hole', undefined));
    expect(nameOf('pair')).toBe('Back of the snap');
  });

  it('and takes no hardware or type of its own', () => {
    const before = store.getState().document;
    store.dispatch(setFastener('pair', { name: 'Rivet', widthMm: 9 }));
    store.dispatch(setFastener('row-pair', { name: 'Rivet', widthMm: 9 }));
    store.dispatch(setHardwareType('pair', 'eyelet'));
    expect(store.getState().document).toBe(before);
  });

  it('and reads the other hole’s, name and all, once it mirrors that one', () => {
    store.dispatch(addHardwareHole('flap', 'other', { x: 10, y: 50 }, 1.5, 'screw'));
    store.dispatch(setSource('pair', 'other'));
    expect(hardwareOf('pair')).toMatchObject({ hardwareType: 'screw' });
    expect(nameOf('pair')).toBe('Screw 3 mm mirrored');
  });

  it('and keeps it as its own when the original is deleted and it is kept', () => {
    store.dispatch(setHardwareType('hole', 'snap'));
    const axis = { origin: { x: 0, y: 0 }, angleRad: 0 };
    store.dispatch(mirrorFeatures(['pair'], ['third'], axis));
    store.dispatch(deleteFeatures(['hole'], 'freeze-dependents'));
    expect(feature('pair')).toMatchObject({
      source: { kind: 'path' },
      hardwareType: 'snap',
      fastener: LINE_24,
    });
    expect(hardwareOf('third').fastener).toEqual(LINE_24);

    // Frozen, it is a hole like any other, and still wears a name it was given.
    store.dispatch(setFastener('pair', { name: 'Stud', widthMm: 9 }));
    expect(nameOf('pair')).toBe('Stud mirrored');
    expect(nameOf('third')).toBe('Stud mirrored mirrored');
  });

  it('and takes it along when copied without its original', () => {
    store.dispatch(setHardwareType('hole', 'snap'));
    const { copied } = copyFeatures(store.getState().document.project, ['pair']);
    expect(copied.features).toMatchObject([
      { source: { kind: 'path' }, hardwareType: 'snap', fastener: LINE_24 },
    ]);
  });

  it('as a mirrored row does, copied onto a mirrored line', () => {
    const rivet = { name: 'Rivet 9 mm', widthMm: 9 };
    store.dispatch(setFastener('row', rivet));
    store.dispatch(mirrorAcrossFold(['mark'], ['mark-pair'], 'fold'));
    const { copied } = copyFeatures(store.getState().document.project, [
      'fold',
      'mark-pair',
      'row-pair',
    ]);
    expect(copied.features.find((f) => f.id === 'row-pair')).toMatchObject({
      source: { op: { type: 'hole-row' } },
      fastener: rivet,
    });
  });
});

describe('hardware from the maker’s list (9.3b)', () => {
  const RIVET = {
    hardwareType: 'rivet',
    radiusMm: 1.5,
    fastener: { name: 'Rivet 9 mm', widthMm: 9 },
  } as const;
  const radiusOf = (id: string) => {
    const at = feature(id);
    return isPunched(at) ? punchRadius(at) : null;
  };

  it('is punched as itself in one step: its hole, its cap and its name', () => {
    const before = store.getState().document;
    store.dispatch(addHardwareHole('flap', 'new', { x: 5, y: 5 }, 1.5, 'rivet', RIVET.fastener));
    expect(feature('new')).toMatchObject({ name: 'Rivet 9 mm', fastener: RIVET.fastener });
    expect(radiusOf('new')).toBe(1.5);
    store.undo();
    expect(store.getState().document).toBe(before);
  });

  it('is refused before it is punched when it would fall through its hole', () => {
    const narrow = { name: 'Rivet', widthMm: 3 };
    expect(() => addHardwareHole('flap', 'new', { x: 5, y: 5 }, 2, 'rivet', narrow)).toThrow(
      RangeError,
    );
    expect(() => takeHardware('hole', { ...RIVET, radiusMm: 5 })).toThrow(RangeError);
    for (const radiusMm of [0, -1, NaN]) {
      expect(() => takeHardware('hole', { ...RIVET, radiusMm })).toThrow(RangeError);
    }
  });

  it('changes type, size and hardware in one step, whichever is the wider', () => {
    // From a hole no 9 mm rivet covers, and back: neither order of two commands would do both.
    const big = {
      hardwareType: 'other',
      radiusMm: 6,
      fastener: { name: 'Concho', widthMm: 30 },
    } as const;
    store.dispatch(takeHardware('hole', big));
    expect(feature('hole')).toMatchObject({ hardwareType: 'other', name: 'Concho' });
    expect(radiusOf('hole')).toBe(6);
    store.dispatch(takeHardware('hole', RIVET));
    expect(feature('hole')).toMatchObject({ hardwareType: 'rivet', name: 'Rivet 9 mm' });
    expect(radiusOf('hole')).toBe(1.5);
    store.undo();
    expect(radiusOf('hole')).toBe(6);
  });

  it('sizes each hole of a row, which has no type, and leaves its pitch', () => {
    const before = feature('row');
    store.dispatch(takeHardware('row', RIVET));
    expect(radiusOf('row')).toBe(1.5);
    expect(feature('row')).not.toHaveProperty('hardwareType');
    expect(feature('row')).toMatchObject({
      source: { op: { ...(before.source as { op: object }).op, radiusMm: 1.5 } },
      fastener: RIVET.fastener,
    });
  });

  it('sizes a hole kept from an edge without moving it, still counted with another', () => {
    const along = { from: 'middle', offsetMm: 0 } as const;
    const op = { type: 'from-edge', radiusMm: 2, edge: 0, insetMm: 12, along } as const;
    const source = { kind: 'derived', sourceId: 'cut', op } as const;
    const own = feature('hole') as HardwareHole;
    store.dispatch(deleteFeatures(['hole'], 'delete-dependents'));
    store.dispatch(addFeature('flap', { ...own, source }));
    store.dispatch(setCountedElsewhere('hole', true));
    store.dispatch(takeHardware('hole', RIVET));
    expect(feature('hole')).toMatchObject({
      source: { ...source, op: { ...op, radiusMm: 1.5 } },
      fastener: RIVET.fastener,
      countedElsewhere: true,
    });
    store.undo();
    expect(feature('hole')).toMatchObject({ source, countedElsewhere: true });
    expect(feature('hole')).not.toHaveProperty('fastener');
  });

  it('is changed at the original and never on its counterpart', () => {
    store.dispatch(mirrorAcrossFold(['hole'], ['pair'], 'fold'));
    const before = store.getState().document;
    store.dispatch(takeHardware('pair', RIVET));
    expect(store.getState().document).toBe(before);
    store.dispatch(takeHardware('hole', RIVET));
    expect(hardwareOf('pair').fastener).toEqual(RIVET.fastener);
  });

  it('sizes a counterpart kept without its original, where it stands', () => {
    store.dispatch(mirrorAcrossFold(['hole'], ['pair'], 'fold'));
    store.dispatch(deleteFeatures(['hole'], 'freeze-dependents'));
    expect(feature('pair')).toMatchObject({ source: { kind: 'path' } });
    store.dispatch(takeHardware('pair', RIVET));
    // The hole was at (20, 30), and the fold is at x = 50.
    const { source } = feature('pair');
    if (source.kind !== 'shape' || source.shape.type !== 'circle') throw new Error('no circle');
    expect(source.shape.radius).toBe(1.5);
    expect(source.shape.centre.x).toBeCloseTo(80, 6);
    expect(source.shape.centre.y).toBeCloseTo(30, 6);
  });

  it('keeps any hole and any hardware that covers it, on the storage grid', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0.01, max: 50, noNaN: true }),
        fc.double({ min: 0, max: 50, noNaN: true }),
        (radiusMm, more) => {
          const widthMm = radiusMm * 2 + more + 0.001;
          store.dispatch(
            takeHardware('hole', { ...RIVET, radiusMm, fastener: { name: 'Any', widthMm } }),
          );
          expect(radiusOf('hole')).toBeCloseTo(radiusMm, 3);
          expect(hardwareOf('hole').fastener!.widthMm).toBeCloseTo(widthMm, 3);
        },
      ),
    );
  });
});

describe('setCountedElsewhere (9.38)', () => {
  const TICK = { countedElsewhere: true };
  /** How many Line 24 snaps the list to buy from says. */
  const snaps = () =>
    productionSummary(evaluate(store.getState().document.project)).hardware.find(
      (line) => line.name === LINE_24.name,
    )?.pieces;

  beforeEach(() => store.dispatch(setFastener('hole', LINE_24)));

  it('ticks a hole and unticks it, one step each, leaving no key behind', () => {
    const before = feature('hole');
    store.dispatch(setCountedElsewhere('hole', true));
    expect(feature('hole')).toEqual({ ...before, ...TICK });
    expect(store.getState().undoLabel).toEqual({ action: 'count-with-another' });
    expect(snaps()).toBe(0);

    store.dispatch(setCountedElsewhere('hole', false));
    expect(feature('hole')).toEqual(before);
    expect(store.getState().undoLabel).toEqual({ action: 'count-by-itself' });
    expect(snaps()).toBe(1);

    store.undo();
    expect(feature('hole')).toMatchObject(TICK);
    store.undo();
    expect(feature('hole')).toEqual(before);
  });

  it('is no edit when it says what is said already, or of what is no hole of its own', () => {
    store.dispatch(mirrorAcrossFold(['hole'], ['pair'], 'fold'));
    const before = store.getState().document;
    store.dispatch(setCountedElsewhere('hole', false));
    // A row's holes are bought once they are named, and not otherwise.
    for (const id of ['pair', 'row', 'cut', 'gone']) store.dispatch(setCountedElsewhere(id, true));
    expect(store.getState().document).toBe(before);

    store.dispatch(setCountedElsewhere('hole', true));
    const ticked = store.getState().document;
    store.dispatch(setCountedElsewhere('hole', true));
    store.dispatch(setFeatureLocked(['hole'], true));
    const locked = store.getState().document;
    store.dispatch(setCountedElsewhere('hole', false));
    expect(store.getState().document).toBe(locked);
    expect(locked).not.toBe(ticked);
  });

  it('outlives a change of its hardware, its size and its place', () => {
    store.dispatch(setCountedElsewhere('hole', true));
    store.dispatch(setHardwareType('hole', 'snap'));
    store.dispatch(setFastener('hole', undefined));
    store.dispatch(setShape('hole', circleShape({ x: 25, y: 30 }, 1.5)));
    store.dispatch(scaleFeatures(['cut'], { pivot: { x: 0, y: 0 }, factors: { x: 2, y: 2 } }));
    expect(feature('hole')).toMatchObject(TICK);
  });

  it('is not said on a mirrored hole, which reads its original’s and keeps it once its own', () => {
    store.dispatch(setCountedElsewhere('hole', true));
    const axis = { origin: { x: 50, y: 0 }, angleRad: Math.PI / 2 };
    store.dispatch(mirrorFeatures(['hole'], ['pair'], axis));
    expect(feature('pair')).not.toHaveProperty('countedElsewhere');
    expect(hardwareOf('pair')).toMatchObject(TICK);
    expect(snaps()).toBe(0);

    store.dispatch(deleteFeatures(['hole'], 'freeze-dependents'));
    expect(feature('pair')).toMatchObject({ source: { kind: 'path' }, ...TICK });
    expect(snaps()).toBe(0);
    // A hole like any other now, so it can be unticked.
    store.dispatch(setCountedElsewhere('pair', false));
    expect(snaps()).toBe(1);
  });

  it('counts a pair across a fold once, however it was made', () => {
    store.dispatch(mirrorAcrossFold(['hole'], ['pair'], 'fold'));
    expect(snaps()).toBe(1);

    // The fold does not come with a copy of the pair, which keeps the line it is on.
    const { project } = store.getState().document;
    const copied = copyFeatures(project, ['hole', 'pair']).copied;
    const pasted = { features: ['hole-2', 'pair-2'], seams: [] };
    store.dispatch(pasteFeatures(copied, pasted, 'flap', null, { x: 0, y: 12.5 }));
    expect(feature('pair-2')).toMatchObject({ source: { op: { axis: { kind: 'line' } } } });
    expect(snaps()).toBe(2);
    store.undo();

    // *Mirror copy* of each half makes two more that meet, neither mirroring the other.
    for (const id of ['hole', 'pair']) {
      const below = mirrorAxisFor(store.getState().document.project, [id], 'vertical')!;
      store.dispatch(mirrorFeatures([id], [`${id}-2`], below));
    }
    expect(snaps()).toBe(2);
    // Turned with their piece, they are what they were.
    const all = ['cut', 'fold', 'hole', 'pair', 'hole-2', 'pair-2'];
    store.dispatch(transformFeatures(all, MatOps.fromRotation(0.3)));
    expect(snaps()).toBe(2);
  });

  it('is copied and pasted with its hole, its piece, or a mirrored hole left without its original', () => {
    store.dispatch(setCountedElsewhere('hole', true));
    store.dispatch(mirrorAcrossFold(['hole'], ['pair'], 'fold'));
    const { project } = store.getState().document;

    const features = (ids: string[], newIds: string[]) =>
      store.dispatch(
        pasteFeatures(
          copyFeatures(project, ids).copied,
          { features: newIds, seams: [] },
          'flap',
          null,
        ),
      );
    features(['hole'], ['hole-2']);
    expect(feature('hole-2')).toMatchObject({ fastener: LINE_24, ...TICK });
    features(['pair'], ['pair-2']);
    expect(feature('pair-2')).toMatchObject({ source: { kind: 'path' }, ...TICK });

    const { pieces } = copyPieces(project, ['flap']);
    const ids = pieces.parts[0]!.features.map((f) => `${f.id}-3`);
    store.dispatch(pastePieces(pieces, { parts: ['flap-3'], features: ids, seams: [] }, null));
    expect(feature('hole-3')).toMatchObject(TICK);
    expect(hardwareOf('pair-3')).toMatchObject(TICK);
    expect(snaps()).toBe(0);
  });
});
