import { evaluate, resolvedFeatures, type Feature } from '@leathercad/domain';
import { PathOps } from '@leathercad/geometry';
import { describe, expect, it } from 'vitest';

import {
  addPart,
  addSkiveBand,
  addStitchLine,
  emptyDocument,
  rectShape,
  setDerivation,
  setShape,
  shapePart,
} from './commands.js';
import { DocumentStore } from './store.js';

/** A 120 × 80 panel to skive along (9.21). */
function panel(): DocumentStore {
  const store = new DocumentStore(emptyDocument('doc', 'Untitled'));
  store.dispatch(
    addPart(shapePart('part-1', 'cut-1', 'Panel', rectShape({ x: 0, y: 0 }, 120, 80, 0))),
  );
  return store;
}

const features = (store: DocumentStore) =>
  store.getState().document.project.parts.flatMap((part) => part.features);

const band = (store: DocumentStore): Feature => {
  const found = features(store).find((f) => f.id === 'skive-1');
  if (found === undefined) throw new Error('no band');
  return found;
};

const innerEdgeLength = (store: DocumentStore): number => {
  const entry = [...resolvedFeatures(evaluate(store.getState().document.project))].find(
    (e) => e.feature.id === 'skive-1',
  );
  if (entry === undefined || !entry.ok) throw new Error('the band did not resolve');
  return PathOps.length(entry.path);
};

describe('adding a skive band (9.21)', () => {
  it('lands on the part as a skive marking that follows the outline, 10 mm wide, skived to 0.6 mm', () => {
    const store = panel();
    store.dispatch(addSkiveBand('part-1', 'skive-1', 'cut-1'));

    expect(band(store)).toEqual({
      id: 'skive-1',
      kind: 'marking-line',
      purpose: 'skive',
      name: 'Skive',
      visible: true,
      locked: false,
      source: {
        kind: 'derived',
        sourceId: 'cut-1',
        op: { type: 'skive-band', widthMm: 10, thicknessLeftMm: 0.6, run: { kind: 'whole' } },
      },
    });
  });

  it('is one step of undo, and undo removes it', () => {
    const store = panel();
    store.dispatch(addSkiveBand('part-1', 'skive-1', 'cut-1'));
    store.undo();

    expect(features(store).map((f) => f.id)).toEqual(['cut-1']);
    store.redo();
    expect(features(store).map((f) => f.id)).toEqual(['cut-1', 'skive-1']);
  });

  it('follows its edge through a resize', () => {
    const store = panel();
    store.dispatch(addSkiveBand('part-1', 'skive-1', 'cut-1'));
    // 2 × (100 + 60): the inner edge of a 10 mm band in a 120 × 80 panel.
    expect(innerEdgeLength(store)).toBeCloseTo(320, 9);

    store.dispatch(setShape('cut-1', rectShape({ x: 0, y: 0 }, 150, 80, 0)));
    expect(innerEdgeLength(store)).toBeCloseTo(380, 9);
  });

  it('takes a new width and thickness left as one edit', () => {
    const store = panel();
    store.dispatch(addSkiveBand('part-1', 'skive-1', 'cut-1'));
    store.dispatch(
      setDerivation('skive-1', {
        type: 'skive-band',
        widthMm: 15,
        thicknessLeftMm: 0.4,
        run: { kind: 'whole' },
      }),
    );

    expect(innerEdgeLength(store)).toBeCloseTo(2 * (90 + 50), 9);
    store.undo();
    expect(innerEdgeLength(store)).toBeCloseTo(320, 9);
  });

  it('is refused on a stitch line, and changes nothing', () => {
    const store = panel();
    store.dispatch(addStitchLine('part-1', 'stitch-1', 'cut-1', 3.5));
    const before = store.getState().document;
    store.dispatch(addSkiveBand('part-1', 'skive-1', 'stitch-1'));

    expect(store.getState().document).toBe(before);
  });
});
