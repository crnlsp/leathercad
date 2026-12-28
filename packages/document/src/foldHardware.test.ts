import { COORDINATE_LIMIT_MM } from '@leathercad/core';
import {
  diagnose,
  evaluate,
  foldRings,
  problemKey,
  productionSummary,
  type FoldHardware,
} from '@leathercad/domain';
import { MatOps, PathOps } from '@leathercad/geometry';
import fc from 'fast-check';
import { beforeEach, describe, expect, it } from 'vitest';

import { acceptWarning } from './accepted.js';
import {
  addFoldLine,
  addPart,
  deleteFeatures,
  emptyDocument,
  mirrorFeatures,
  rectShape,
  scaleFeatures,
  setFeatureLocked,
  setFoldDirection,
  setFoldHardware,
  setFoldNesting,
  setPartQuantity,
  setSource,
  shapePart,
  transformFeatures,
  translateFeatures,
} from './commands.js';
import { copyFeatures, copyPieces, pasteFeatures, pastePieces } from './pieces.js';
import { DocumentStore } from './store.js';
import { featureIn } from '../test/reading.js';

const D_RING: FoldHardware = { name: 'D-ring', insideMm: 25, thicknessMm: 4 };

let store: DocumentStore;
beforeEach(() => {
  store = new DocumentStore(emptyDocument('p'));
  store.dispatch(addPart(shapePart('strap', 'cut', 'Strap', rectShape({ x: 0, y: 0 }, 200, 24))));
  const points = [
    { x: 20, y: -3 },
    { x: 20, y: 30 },
  ];
  const source = { kind: 'path', path: PathOps.polyline(points, false) } as const;
  store.dispatch(addFoldLine('strap', 'fold', source));
});

const project = () => store.getState().document.project;
const feature = (id: string) => featureIn(project(), id)!;
/** The ring a fold goes round, as everything reads it. */
const ringOf = (id: string) => foldRings(project())(feature(id));
const rings = () => productionSummary(evaluate(project())).hardware;
const tooWide = () => diagnose(project()).filter((d) => d.problem.code === 'STRAP_TOO_WIDE');
/** The strap's other end, mirrored about its middle. */
const mirrorEnd = () =>
  store.dispatch(
    mirrorFeatures(['fold'], ['other-end'], { origin: { x: 100, y: 0 }, angleRad: Math.PI / 2 }),
  );

describe('setFoldHardware (9.39)', () => {
  it('says what a fold goes round, cleaned and quantised, as one step that undoes whole', () => {
    const before = store.getState().document;
    const typed = { name: 'D\tring', insideMm: 25.000_04, thicknessMm: 3.999_96 };
    store.dispatch(setFoldHardware('fold', typed));
    expect(feature('fold')).toMatchObject({ holds: { ...D_RING, name: 'D ring' } });
    expect(store.getState().undoLabel).toEqual({ action: 'change-fold-hardware' });

    store.undo();
    expect(store.getState().document).toEqual(before);
    store.redo();
    expect(ringOf('fold')).toEqual({ ...D_RING, name: 'D ring' });
  });

  it('unsays it whole, leaving no key behind', () => {
    const before = feature('fold');
    store.dispatch(setFoldHardware('fold', D_RING));
    store.dispatch(setFoldHardware('fold', undefined));
    expect(feature('fold')).toEqual(before);
    expect(feature('fold')).not.toHaveProperty('holds');
  });

  it('throws for no name, and for a size no ring has or no file can hold', () => {
    for (const name of ['', ' \n', '\u202e']) {
      expect(() => setFoldHardware('fold', { ...D_RING, name })).toThrow(RangeError);
    }
    const sizes = [0, -1, 0.000_01, COORDINATE_LIMIT_MM + 1, Number.NaN, Number.POSITIVE_INFINITY];
    for (const mm of sizes) {
      expect(() => setFoldHardware('fold', { ...D_RING, insideMm: mm })).toThrow(/inside/);
      expect(() => setFoldHardware('fold', { ...D_RING, thicknessMm: mm })).toThrow(/thick/);
    }
    expect(() =>
      setFoldHardware('fold', { ...D_RING, insideMm: COORDINATE_LIMIT_MM }),
    ).not.toThrow();
  });

  it('keeps a field it does not know', () => {
    const newer = { ...D_RING, finish: 'brass' };
    store.dispatch(setFoldHardware('fold', newer));
    expect(feature('fold')).toHaveProperty('holds', newer);
  });

  it('is no edit when it says what is said already, or of what is no fold, or locked', () => {
    const bare = store.getState().document;
    for (const id of ['cut', 'gone']) store.dispatch(setFoldHardware(id, D_RING));
    store.dispatch(setFoldHardware('fold', undefined));
    expect(store.getState().document).toBe(bare);

    store.dispatch(setFoldHardware('fold', D_RING));
    const said = store.getState().document;
    store.dispatch(setFoldHardware('fold', { ...D_RING }));
    expect(store.getState().document).toBe(said);

    store.dispatch(setFeatureLocked(['fold'], true));
    const locked = store.getState().document;
    store.dispatch(setFoldHardware('fold', undefined));
    expect(store.getState().document).toBe(locked);
  });

  it('outlives every other edit of the fold and its piece, at the size it was said', () => {
    store.dispatch(setFoldHardware('fold', D_RING));
    store.dispatch(addPart(shapePart('b', 'cut-b', 'Lining', rectShape({ x: 0, y: 90 }, 90, 24))));
    store.dispatch(setFoldNesting('fold', { layer: 'outer', otherPartId: 'b', betweenMm: 1 }));
    store.dispatch(setFoldNesting('fold', undefined));
    store.dispatch(setFoldDirection('fold', 'mountain'));
    store.dispatch(translateFeatures(['cut'], { x: 13, y: -4 }));
    store.dispatch(transformFeatures(['cut', 'fold'], MatOps.fromRotation(0.7)));
    store.dispatch(scaleFeatures(['cut'], { pivot: { x: 0, y: 0 }, factors: { x: 2, y: 2 } }));
    expect(feature('fold')).toMatchObject({ holds: D_RING });
  });

  it('warns once the strap is scaled past its ring, and undo takes the warning back', () => {
    store.dispatch(setFoldHardware('fold', D_RING));
    expect(tooWide()).toEqual([]);
    store.dispatch(scaleFeatures(['cut'], { pivot: { x: 0, y: 0 }, factors: { x: 1.1, y: 1.1 } }));
    expect(tooWide()[0]?.problem.facts).toMatchObject({ widthMm: expect.closeTo(26.4, 9) });
    store.undo();
    expect(tooWide()).toEqual([]);
  });

  it('level with its ring stays level however the piece is turned', () => {
    store.dispatch(setFoldHardware('fold', { ...D_RING, insideMm: 24 }));
    const level = store.getState().document;
    const turn = fc.oneof(
      fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
      // A hair either side of level: a rectangle under EPS_ANGLE is drawn unturned, its fold is not.
      fc.constantFrom(1e-10, -1e-10, 9e-10, 1e-9, -1e-9, 1e-7, -1e-7, Math.PI / 2 - 1e-10),
    );
    fc.assert(
      fc.property(fc.array(turn, { minLength: 1, maxLength: 4 }), (turns) => {
        store.reset(level);
        for (const angle of turns) {
          const m = MatOps.fromRotationAround({ x: 311, y: -40 }, angle);
          store.dispatch(transformFeatures(['cut', 'fold'], m));
        }
        expect(tooWide()).toEqual([]);
      }),
    );
  });
});

describe('a mirrored fold’s ring', () => {
  beforeEach(() => {
    store.dispatch(setFoldHardware('fold', D_RING));
    mirrorEnd();
  });

  it('is its original’s: none is kept on it, and none can be said of it', () => {
    expect(feature('other-end')).not.toHaveProperty('holds');
    expect(ringOf('other-end')).toEqual(D_RING);
    expect(rings()).toEqual([{ ...D_RING, holes: 0, pieces: 2 }]);
    const before = store.getState().document;
    store.dispatch(setFoldHardware('other-end', { ...D_RING, name: 'Buckle' }));
    store.dispatch(setFoldHardware('other-end', undefined));
    expect(store.getState().document).toBe(before);
  });

  it('changes with its original’s, warning on both ends', () => {
    store.dispatch(setFoldHardware('fold', { ...D_RING, insideMm: 20 }));
    expect(tooWide().map((d) => d.featureId)).toEqual(['fold', 'other-end']);
    store.dispatch(setFoldHardware('fold', undefined));
    expect(rings()).toEqual([]);
  });

  it('is kept as its own when the original is deleted and it is kept, one step to undo', () => {
    const before = store.getState().document;
    store.dispatch(deleteFeatures(['fold'], 'freeze-dependents'));
    expect(feature('other-end')).toMatchObject({ source: { kind: 'path' }, holds: D_RING });
    expect(rings()).toEqual([{ ...D_RING, holes: 0, pieces: 1 }]);
    store.undo();
    expect(store.getState().document).toEqual(before);
  });

  it('comes along when copied without its original, and is read from it when copied with it', () => {
    expect(copyFeatures(project(), ['other-end']).copied.features).toMatchObject([
      { source: { kind: 'path' }, holds: D_RING },
    ]);
    const both = copyFeatures(project(), ['fold', 'other-end']).copied;
    const ids = { features: ['fold-2', 'other-end-2'], seams: [] };
    store.dispatch(pasteFeatures(both, ids, 'strap', null, { x: 0, y: 0 }));
    expect(feature('other-end-2')).not.toHaveProperty('holds');
    expect(ringOf('other-end-2')).toEqual(D_RING);
    expect(rings()).toEqual([{ ...D_RING, holes: 0, pieces: 4 }]);
  });

  it('is copied with its piece, to be counted for each piece cut', () => {
    const { pieces } = copyPieces(project(), ['strap']);
    const ids = pieces.parts[0]!.features.map((f) => `${f.id}-2`);
    store.dispatch(pastePieces(pieces, { parts: ['strap-2'], features: ids, seams: [] }, null));
    expect(ringOf('fold-2')).toEqual(D_RING);
    store.dispatch(setPartQuantity('strap', 3));
    expect(rings()).toEqual([{ ...D_RING, holes: 0, pieces: 8 }]);
  });

  it('is the other fold’s once it mirrors that one', () => {
    const points = [
      { x: 60, y: -3 },
      { x: 60, y: 30 },
    ];
    const source = { kind: 'path', path: PathOps.polyline(points, false) } as const;
    store.dispatch(addFoldLine('strap', 'middle', source));
    store.dispatch(setFoldHardware('middle', { ...D_RING, name: 'Buckle' }));
    store.dispatch(setSource('other-end', 'middle'));
    expect(ringOf('other-end')?.name).toBe('Buckle');
  });
});

it('an accepted warning is quiet until the ring or the strap changes', () => {
  store.dispatch(setFoldHardware('fold', { ...D_RING, insideMm: 20 }));
  store.dispatch(acceptWarning(problemKey(tooWide()[0]!.problem)));
  const accepted = () => tooWide()[0]?.accepted === true;
  expect(accepted()).toBe(true);
  store.dispatch(setFoldHardware('fold', { name: 'Buckle', insideMm: 20, thicknessMm: 3 }));
  store.dispatch(translateFeatures(['cut', 'fold'], { x: 40, y: 7 }));
  expect(accepted()).toBe(true);
  store.dispatch(setFoldHardware('fold', { ...D_RING, insideMm: 21 }));
  expect(accepted()).toBe(false);
  store.undo();
  expect(accepted()).toBe(true);
  store.dispatch(scaleFeatures(['cut'], { pivot: { x: 0, y: 0 }, factors: { x: 1, y: 1.1 } }));
  expect(accepted()).toBe(false);
});
