import {
  DocumentStore,
  acceptWarning,
  addFoldLine,
  addHardwareHole,
  addPart,
  addStitchHoles,
  addStitchLine,
  emptyDocument,
  mirrorAcrossFold,
  mirrorFeatures,
  rectShape,
  setDerivation,
  setFastener,
  setShape,
  shapePart,
  transformFeatures,
  translateFeatures,
} from '@leathercad/document';
import { diagnose, problemKey, type Project } from '@leathercad/domain';
import { MatOps, PathOps, type Vec2 } from '@leathercad/geometry';
import { loadProject, saveProject } from '@leathercad/persist';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

/**
 * Accepted warnings through real files (9.16): what the maker weighed stays
 * accepted however far its piece is moved and however often it is saved, and
 * is said again when the leather is other than it was.
 */

const saving = { applicationVersion: '1.8.1', now: () => new Date('2026-12-25T00:00:00.000Z') };

const projectOf = (store: DocumentStore): Project => store.getState().document.project;

/** The project saved and opened again. */
const reopened = (store: DocumentStore): DocumentStore =>
  new DocumentStore({ project: loadProject(saveProject(projectOf(store), saving)).project });

const LEFT = ['outline', 'rivet'];
const RIGHT = ['outline-2', 'rivet-2'];

/** Every warning said of the rivets, and whether it is accepted. */
const said = (store: DocumentStore): Record<string, boolean> =>
  Object.fromEntries(
    diagnose(projectOf(store)).map((d) => [problemKey(d.problem), d.accepted === true]),
  );
const acceptAll = (store: DocumentStore): void => {
  for (const key of Object.keys(said(store))) store.dispatch(acceptWarning(key));
};

/** A 100 × 60 piece with a rivet 0.8 mm from its left edge. */
function riveted(): DocumentStore {
  const store = new DocumentStore(emptyDocument('project'));
  store.dispatch(
    addPart(shapePart('panel', 'outline', 'Panel', rectShape({ x: 0, y: 0 }, 100, 60, 0))),
  );
  store.dispatch(addHardwareHole('panel', 'rivet', { x: 2.8, y: 30 }, 2));
  return store;
}

const mm = fc.integer({ min: -30_000_000, max: 30_000_000 }).map((n) => n / 10_000);
const by = fc.record({ x: mm, y: mm });
// Any way the board can be turned, and a hair either side of level.
const angle = fc.oneof(
  fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
  fc.constantFrom(0, 1e-7, -1e-7, 4e-7, -4e-7, Math.PI / 2, Math.PI, Math.PI - 4e-7),
);

const BOTH = { 'HOLE_TOO_CLOSE_TO_EDGE:rivet': true, 'HOLE_TOO_CLOSE_TO_EDGE:rivet-2': true };

describe('accepted warnings through a file (9.16)', () => {
  it.each([100, 200, 400, 3000])(
    'a hole mirrored on its own piece stays accepted with the piece moved %s mm and saved',
    (y) => {
      const store = riveted();
      const axis = { origin: { x: 50, y: 0 }, angleRad: Math.PI / 2 };
      store.dispatch(mirrorFeatures(['rivet'], ['rivet-2'], axis));
      acceptAll(store);
      store.dispatch(translateFeatures([...LEFT, 'rivet-2'], { x: 0, y }));
      expect(said(store)).toEqual(BOTH);
      expect(said(reopened(store))).toEqual(BOTH);
    },
  );

  it.each([160, 400, 1900])('and with it moved %s mm away, saved there, and moved back', (y) => {
    const store = riveted();
    const axis = { origin: { x: 50, y: 0 }, angleRad: Math.PI / 2 };
    store.dispatch(mirrorFeatures(['rivet'], ['rivet-2'], axis));
    acceptAll(store);
    const all = [...LEFT, 'rivet-2'];
    store.dispatch(translateFeatures(all, { x: 0, y }));
    const back = reopened(store);
    back.dispatch(translateFeatures(all, { x: 0, y: -y }));
    expect(said(back)).toEqual(BOTH);
    expect(said(reopened(back))).toEqual(BOTH);
  });

  const step = fc.record({
    ids: fc.constantFrom(LEFT, RIGHT, [...LEFT, ...RIGHT]),
    by,
    saved: fc.boolean(),
  });

  /** A mirrored pair, its mirror line at any angle, both warnings accepted. */
  const paired = (origin: Vec2, angleRad: number): DocumentStore => {
    const store = riveted();
    store.dispatch(mirrorFeatures(LEFT, RIGHT, { origin, angleRad }, ['panel-2']));
    acceptAll(store);
    expect(said(store)).toEqual(BOTH);
    return store;
  };

  it('a mirrored piece stays accepted through any moves and saves, at any angle, metres apart', () => {
    fc.assert(
      fc.property(by, angle, fc.array(step, { maxLength: 5 }), (origin, angleRad, steps) => {
        let store = paired(origin, angleRad);
        for (const { ids, by, saved } of steps) {
          store.dispatch(translateFeatures(ids, by));
          if (saved) store = reopened(store);
          expect(said(store)).toEqual(BOTH);
        }
        expect(said(reopened(store))).toEqual(BOTH);
      }),
    );
  });

  it('and is said again once its original, or how it is turned, is other than it was', () => {
    const change = fc.constantFrom('hole', 'turn');
    fc.assert(
      fc.property(by, angle, by, change, (origin, angleRad, moved, what) => {
        const store = paired(origin, angleRad);
        store.dispatch(translateFeatures([...LEFT, ...RIGHT], moved));
        const turned = MatOps.fromRotation(0.001);
        store.dispatch(
          what === 'hole'
            ? translateFeatures(['rivet'], { x: 0.1, y: 0 })
            : transformFeatures(RIGHT, turned),
        );
        expect(said(reopened(store))['HOLE_TOO_CLOSE_TO_EDGE:rivet-2']).toBe(false);
      }),
    );
  });
});

/**
 * What a punched hole hits (9.23a) is kept by two features, not by the piece's
 * outline: the hole, and the stitching, fold or hole it cuts into.
 */
describe('accepted hole warnings through a file (9.23a)', () => {
  const PIECE = ['outline', 'stitch', 'holes', 'fold', 'sewn', 'folded', 'near', 'meets', 'snap'];
  const MIRRORED = PIECE.map((id) => `${id}-2`);

  const snapOf = (widthMm: number, name = 'Snap') => setFastener('snap', { name, widthMm });

  /** Every hole warning, and whether it is accepted. */
  const hits = (store: DocumentStore): Record<string, boolean> =>
    Object.fromEntries(Object.entries(said(store)).filter(([key]) => key.startsWith('HARDWARE_')));
  const acceptHits = (store: DocumentStore): void => {
    for (const key of Object.keys(hits(store))) store.dispatch(acceptWarning(key));
  };

  /**
   * A stitched, folded 100 × 60 piece: one rivet on the stitching, one on the fold,
   * two that meet, and a snap whose cap alone is on the fold (9.23b).
   */
  const punched = (): DocumentStore => {
    const store = new DocumentStore(emptyDocument('project'));
    const at = (x: number, y: number): Vec2 => ({ x, y });
    const fold = PathOps.polyline([at(50, 0), at(50, 60)], false);
    for (const each of [
      addPart(shapePart('panel', 'outline', 'Panel', rectShape(at(0, 0), 100, 60, 0))),
      addStitchLine('panel', 'stitch', 'outline', 3),
      addStitchHoles('panel', 'holes', 'stitch'),
      addFoldLine('panel', 'fold', { kind: 'path', path: fold }),
      addHardwareHole('panel', 'sewn', at(20, 4), 2.5),
      addHardwareHole('panel', 'folded', at(51, 30), 2.5),
      addHardwareHole('panel', 'near', at(75, 30), 2.5),
      addHardwareHole('panel', 'meets', at(78, 32), 2.5),
      addHardwareHole('panel', 'snap', at(45, 45), 2.5),
      snapOf(14.3),
    ])
      store.dispatch(each);
    return store;
  };

  const ON_LEFT = [
    'HARDWARE_OVER_STITCHING:sewn:holes',
    'HARDWARE_ON_FOLD:folded:fold',
    'HARDWARE_HOLES_MEET:meets:near',
    'HARDWARE_ON_FOLD:snap:fold:cap',
  ];
  const ON_RIGHT = [
    'HARDWARE_OVER_STITCHING:sewn-2:holes-2',
    'HARDWARE_ON_FOLD:folded-2:fold-2',
    'HARDWARE_HOLES_MEET:meets-2:near-2',
    'HARDWARE_ON_FOLD:snap-2:fold-2:cap',
  ];
  const all = (keys: readonly string[], accepted: boolean) =>
    Object.fromEntries(keys.map((key) => [key, accepted]));

  /** The piece and its mirrored counterpart, all eight accepted. */
  const paired = (origin: Vec2, angleRad: number): DocumentStore => {
    const store = punched();
    store.dispatch(mirrorFeatures(PIECE, MIRRORED, { origin, angleRad }, ['panel-2']));
    expect(hits(store)).toEqual(all([...ON_LEFT, ...ON_RIGHT], false));
    acceptHits(store);
    expect(hits(store)).toEqual(all([...ON_LEFT, ...ON_RIGHT], true));
    return store;
  };

  const step = fc.record({
    ids: fc.constantFrom(PIECE, MIRRORED, [...PIECE, ...MIRRORED]),
    by,
    then: fc.constantFrom('nothing', 'save', 'undo', 'undo and redo'),
  });

  it('stay accepted on a piece and its mirror through any moves, saves, undos and redos', () => {
    fc.assert(
      fc.property(by, angle, fc.array(step, { maxLength: 4 }), (origin, angleRad, steps) => {
        let store = paired(origin, angleRad);
        for (const { ids, by, then } of steps) {
          const before = projectOf(store);
          store.dispatch(translateFeatures(ids, by));
          const moved = projectOf(store) !== before;
          if (then === 'save') store = reopened(store);
          if (moved && then.startsWith('undo')) store.undo();
          if (moved && then.endsWith('redo')) store.redo();
          expect(hits(store)).toEqual(all([...ON_LEFT, ...ON_RIGHT], true));
        }
        expect(hits(reopened(store))).toEqual(all([...ON_LEFT, ...ON_RIGHT], true));
      }),
    );
  });

  const nudged = (id: string) => translateFeatures([id], { x: 0.1, y: 0.1 });
  const grown = (id: string, centre: Vec2) => setShape(id, { type: 'circle', centre, radius: 2.6 });
  it.each([
    ['the hole over the stitching moves', nudged('sewn'), [0]],
    ['that hole grows', grown('sewn', { x: 20, y: 4 }), [0]],
    [
      'the stitching is set further in',
      setDerivation('stitch', {
        type: 'offset',
        distanceMm: 3.1,
        side: 'inward',
        run: { kind: 'whole' },
      }),
      [0],
    ],
    [
      'the iron is another',
      setDerivation('holes', {
        type: 'stitch-holes',
        pitchMm: 3,
        mode: 'fit-whole',
        corners: 'hole-at-corner',
      }),
      [0],
    ],
    ['the hole on the fold moves', nudged('folded'), [1]],
    ['the fold moves', nudged('fold'), [1, 3]],
    ['the later of two that meet moves', nudged('meets'), [2]],
    ['the earlier of them moves', nudged('near'), [2]],
    ['the cap on the fold is wider', snapOf(15), [3]],
  ])('are said again on both pieces when %s, and those alone', (_, change, which) => {
    const store = paired({ x: 130, y: 7 }, 1.2);
    store.dispatch(translateFeatures(MIRRORED, { x: 400, y: -90 }));
    const before = projectOf(store);
    store.dispatch(change);
    expect(projectOf(store)).not.toBe(before);
    const now = all([...ON_LEFT, ...ON_RIGHT], true);
    for (const i of which) {
      now[ON_LEFT[i]!] = false;
      now[ON_RIGHT[i]!] = false;
    }
    expect(hits(store)).toEqual(now);
    expect(hits(reopened(store))).toEqual(now);
    store.undo();
    expect(hits(store)).toEqual(all([...ON_LEFT, ...ON_RIGHT], true));
    store.redo();
    expect(hits(store)).toEqual(now);
  });

  it('stay accepted where a hole is mirrored on its own piece, and end with its mirror line', () => {
    fc.assert(
      fc.property(by, by, (there, further) => {
        const store = punched();
        // `folded-2` lies at x = 49, over the fold and into the hole it mirrors.
        store.dispatch(mirrorAcrossFold(['folded'], ['folded-2'], 'fold'));
        const across = [
          ...ON_LEFT,
          'HARDWARE_ON_FOLD:folded-2:fold',
          'HARDWARE_HOLES_MEET:folded-2:folded',
        ];
        acceptHits(store);
        expect(hits(store)).toEqual(all(across, true));
        const whole = [...PIECE, 'folded-2'];
        store.dispatch(translateFeatures(whole, there));
        const back = reopened(store);
        back.dispatch(translateFeatures(whole, further));
        expect(hits(reopened(back))).toEqual(all(across, true));

        back.dispatch(nudged('fold'));
        expect(hits(back)).toMatchObject({
          'HARDWARE_ON_FOLD:folded-2:fold': false,
          'HARDWARE_HOLES_MEET:folded-2:folded': false,
          'HARDWARE_HOLES_MEET:meets:near': true,
        });
      }),
    );
  });
});
