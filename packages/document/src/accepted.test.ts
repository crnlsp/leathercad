import { diagnose, problemKey, type Project } from '@leathercad/domain';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { acceptWarning, unacceptWarning } from './accepted.js';
import {
  addHardwareHole,
  addPart,
  addStitchHoles,
  addStitchLine,
  emptyDocument,
  mirrorAxisFor,
  mirrorFeatures,
  rectShape,
  setShape,
  shapePart,
  translateFeatures,
} from './commands.js';
import { DocumentStore } from './store.js';

/** A panel stitched 1 mm in: its holes too near the edge (a warning). */
function tooClose(): DocumentStore {
  const store = new DocumentStore(emptyDocument('project'));
  store.dispatch(
    addPart(shapePart('panel', 'outline', 'Panel', rectShape({ x: 0, y: 0 }, 105, 70, 4))),
  );
  store.dispatch(addStitchLine('panel', 'stitch', 'outline', 1));
  store.dispatch(addStitchHoles('panel', 'holes', 'stitch', { pitchMm: 3.85 }));
  return store;
}

const project = (store: DocumentStore): Project => store.getState().document.project;
const warningKey = (store: DocumentStore): string => {
  const found = diagnose(project(store)).find((d) => d.problem.code === 'HOLE_TOO_CLOSE_TO_EDGE');
  if (found === undefined) throw new Error('no warning');
  return problemKey(found.problem);
};
const accepted = (store: DocumentStore) =>
  diagnose(project(store))
    .filter((d) => d.accepted === true)
    .map((d) => d.problem.code);

describe('accepting a warning (9.16)', () => {
  it('accept and un-accept are one undo step each', () => {
    const store = tooClose();
    const key = warningKey(store);
    store.dispatch(acceptWarning(key));
    expect(accepted(store)).toEqual(['HOLE_TOO_CLOSE_TO_EDGE']);
    expect(store.getState().undoLabel).toEqual({ action: 'accept-warning' });
    store.dispatch(unacceptWarning(key));
    expect(accepted(store)).toEqual([]);
    expect(store.getState().undoLabel).toEqual({ action: 'unaccept-warning' });
    store.undo();
    expect(accepted(store)).toEqual(['HOLE_TOO_CLOSE_TO_EDGE']);
    store.undo();
    expect(accepted(store)).toEqual([]);
    expect(project(store).acceptedWarnings).toBeUndefined();
  });

  it('accepting again after the cause changed replaces the stale entry, never adds a second', () => {
    const store = tooClose();
    const key = warningKey(store);
    store.dispatch(acceptWarning(key));
    store.dispatch(addStitchLine('panel', 'stitch-2', 'outline', 2));
    store.dispatch(acceptWarning(key));
    expect(project(store).acceptedWarnings?.filter((e) => e.problemKey === key)).toHaveLength(1);
  });

  it('on a mirrored piece it stays through a move of either piece, whichever way', () => {
    const drawn = ['outline', 'stitch', 'holes'];
    const mirrored = drawn.map((id) => `${id}-2`);
    for (const direction of ['horizontal', 'vertical'] as const) {
      const store = tooClose();
      const axis = mirrorAxisFor(project(store), drawn, direction)!;
      store.dispatch(mirrorFeatures(drawn, mirrored, axis, ['panel-2']));
      const keys = diagnose(project(store)).map((d) => problemKey(d.problem));
      expect(keys).toEqual(['HOLE_TOO_CLOSE_TO_EDGE:holes', 'HOLE_TOO_CLOSE_TO_EDGE:holes-2']);
      for (const key of keys) store.dispatch(acceptWarning(key));
      // Along the mirror line, square to it, and both.
      for (const [x, y] of [
        [10, 0],
        [0, 10],
        [7, 3],
      ] as const) {
        store.dispatch(translateFeatures(mirrored, { x, y }));
        expect(accepted(store), `the counterpart by ${x}, ${y}`).toHaveLength(2);
        store.dispatch(translateFeatures(['outline'], { x, y }));
        expect(accepted(store), `the original by ${x}, ${y}`).toHaveLength(2);
        store.dispatch(translateFeatures([...drawn, ...mirrored], { x, y }));
        expect(accepted(store), `both by ${x}, ${y}`).toHaveLength(2);
      }
    }
  });

  it('on a hole mirrored on its own piece it stays when the piece moves along the mirror line', () => {
    const store = tooClose();
    store.dispatch(addHardwareHole('panel', 'rivet', { x: 102, y: 35 }, 2));
    const axis = { origin: { x: 52.5, y: 0 }, angleRad: Math.PI / 2 };
    store.dispatch(mirrorFeatures(['rivet'], ['rivet-2'], axis));
    const key = 'HOLE_TOO_CLOSE_TO_EDGE:rivet-2';
    store.dispatch(acceptWarning(key));
    const piece = ['outline', 'stitch', 'holes', 'rivet', 'rivet-2'];
    store.dispatch(translateFeatures(piece, { x: 7, y: 30 }));
    expect(accepted(store)).toEqual(['HOLE_TOO_CLOSE_TO_EDGE']);
    store.dispatch(translateFeatures(['rivet-2'], { x: -0.2, y: 0 }));
    expect(diagnose(project(store)).map((d) => problemKey(d.problem))).toContain(key);
    expect(accepted(store)).toEqual([]);
  });

  it('on a mirrored piece it stays through any moves, and comes back when the original changes', () => {
    const drawn = ['outline', 'stitch', 'holes'];
    const mirrored = drawn.map((id) => `${id}-2`);
    const mm = fc.integer({ min: -5_000_000, max: 5_000_000 }).map((n) => n / 10_000);
    const moves = fc.array(
      fc.tuple(fc.constantFrom(drawn, mirrored, [...drawn, ...mirrored]), mm, mm),
      { maxLength: 6 },
    );
    fc.assert(
      fc.property(moves, fc.constantFrom('horizontal', 'vertical'), (each, direction) => {
        const store = tooClose();
        const axis = mirrorAxisFor(project(store), drawn, direction)!;
        store.dispatch(mirrorFeatures(drawn, mirrored, axis, ['panel-2']));
        const key = 'HOLE_TOO_CLOSE_TO_EDGE:holes-2';
        store.dispatch(acceptWarning(key));
        for (const [ids, x, y] of each) store.dispatch(translateFeatures(ids, { x, y }));
        expect(accepted(store)).toEqual(['HOLE_TOO_CLOSE_TO_EDGE']);
        store.dispatch(setShape('outline', rectShape({ x: 0, y: 0 }, 105, 71, 4)));
        expect(accepted(store)).toEqual([]);
      }),
    );
  });

  it('changes nothing for an error, an accepted warning, or a key nothing has', () => {
    const store = tooClose();
    store.dispatch(addStitchLine('panel', 'deep', 'outline', 60));
    const error = diagnose(project(store)).find((d) => d.severity === 'error');
    expect(error).toBeDefined();
    const before = store.getState().document;
    expect(acceptWarning(problemKey(error!.problem)).apply(before)).toBe(before);
    expect(acceptWarning('NO_SUCH:thing').apply(before)).toBe(before);
    expect(unacceptWarning(warningKey(store)).apply(before)).toBe(before);
    const once = acceptWarning(warningKey(store)).apply(before);
    expect(acceptWarning(warningKey(store)).apply(once)).toBe(once);
  });
});
