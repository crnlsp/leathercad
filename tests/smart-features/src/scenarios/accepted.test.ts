import {
  DocumentStore,
  acceptWarning,
  addHardwareHole,
  addPart,
  emptyDocument,
  mirrorFeatures,
  rectShape,
  shapePart,
  transformFeatures,
  translateFeatures,
} from '@leathercad/document';
import { diagnose, problemKey, type Project } from '@leathercad/domain';
import { MatOps, type Vec2 } from '@leathercad/geometry';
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

  const mm = fc.integer({ min: -30_000_000, max: 30_000_000 }).map((n) => n / 10_000);
  const by = fc.record({ x: mm, y: mm });
  // Any way the board can be turned, and a hair either side of level.
  const angle = fc.oneof(
    fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
    fc.constantFrom(0, 1e-7, -1e-7, 4e-7, -4e-7, Math.PI / 2, Math.PI, Math.PI - 4e-7),
  );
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
