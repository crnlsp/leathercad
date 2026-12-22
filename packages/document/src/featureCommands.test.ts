import { PathOps } from '@leathercad/geometry';
import { describe, expect, it } from 'vitest';

import {
  addDrawnStitchLine,
  addFoldLine,
  addHardwareHole,
  addMarkingLine,
  addPart,
  deleteFeatures,
  emptyDocument,
  rectShape,
  setFoldDirection,
  setFoldNesting,
  setHardwareType,
  setMarkingPurpose,
  setPocketRequirement,
  shapePart,
} from './commands.js';
import type { Command } from './document.js';
import { DocumentStore } from './store.js';

/** A 100 × 60 panel with nothing on it yet. */
function storeWithPanel(): DocumentStore {
  const store = new DocumentStore(emptyDocument('doc', 'Untitled'));
  store.dispatch(
    addPart(shapePart('part-1', 'cut-1', 'Panel', rectShape({ x: 0, y: 0 }, 100, 60))),
  );
  return store;
}

/** Straight down the middle — a bifold's spine. */
const spine = {
  kind: 'path',
  path: PathOps.polyline(
    [
      { x: 50, y: 0 },
      { x: 50, y: 60 },
    ],
    false,
  ),
} as const;

const where = (store: DocumentStore): { part: string; id: string }[] =>
  store
    .getState()
    .document.project.parts.flatMap((p) => p.features.map((f) => ({ part: p.id, id: f.id })));

const feature = (store: DocumentStore, id: string) =>
  store
    .getState()
    .document.project.parts.flatMap((p) => p.features)
    .find((f) => f.id === id);

describe('adding a fold line, a marking line or a hardware hole', () => {
  const additions: readonly [string, Command][] = [
    ['a fold line', addFoldLine('part-1', 'new-1', spine)],
    ['a marking line', addMarkingLine('part-1', 'new-1', spine, 'glue-area')],
    ['a hardware hole', addHardwareHole('part-1', 'new-1', { x: 10, y: 10 }, 2, 'rivet')],
  ];

  it.each(additions)('undoes %s in one step, and redo puts it back on the same part', (_, add) => {
    const store = storeWithPanel();
    store.dispatch(add);
    expect(where(store)).toContainEqual({ part: 'part-1', id: 'new-1' });

    store.undo();
    expect(where(store)).toEqual([{ part: 'part-1', id: 'cut-1' }]);

    store.redo();
    expect(where(store)).toEqual([
      { part: 'part-1', id: 'cut-1' },
      { part: 'part-1', id: 'new-1' },
    ]);
  });

  it('names a hole for what it is for and the punch that makes it', () => {
    const store = storeWithPanel();
    store.dispatch(addHardwareHole('part-1', 'h-4', { x: 10, y: 10 }, 2, 'rivet'));
    store.dispatch(addHardwareHole('part-1', 'h-25', { x: 30, y: 10 }, 1.25, 'snap'));

    // The record holds a radius; the name is in the diameter stamped on the punch.
    expect(feature(store, 'h-4')?.name).toBe('Rivet 4 mm');
    expect(feature(store, 'h-25')?.name).toBe('Snap 2.5 mm');
  });
});

describe('deleting the outline', () => {
  it('leaves a fold line on the panel, because a drawn line has no source to lose', () => {
    const store = storeWithPanel();
    store.dispatch(addFoldLine('part-1', 'fold-1', spine));

    store.dispatch(deleteFeatures(['cut-1']));

    // Only *derived* features follow their source out. A fold line was drawn,
    // so it stays — and so does the part, which still has something in it.
    expect(where(store)).toEqual([{ part: 'part-1', id: 'fold-1' }]);
  });
});

describe("a feature's own parameters", () => {
  it('changes a fold direction as one undoable step', () => {
    const store = storeWithPanel();
    store.dispatch(addFoldLine('part-1', 'fold-1', spine));

    store.dispatch(setFoldDirection('fold-1', 'mountain'));
    expect(feature(store, 'fold-1')).toMatchObject({ direction: 'mountain' });

    store.undo();
    expect(feature(store, 'fold-1')).toMatchObject({ direction: 'valley' });
  });

  it('says what a fold folds round, quantised, and drops it whole when unsaid (9.1a)', () => {
    const store = storeWithPanel();
    store.dispatch(
      addPart(shapePart('part-2', 'cut-2', 'Lining', rectShape({ x: 0, y: 80 }, 97, 60))),
    );
    store.dispatch(addFoldLine('part-1', 'fold-1', spine));
    expect(Object.keys(feature(store, 'fold-1')!)).not.toContain('nesting');

    const round = { layer: 'outer', otherPartId: 'part-2', betweenMm: 3.000_04 } as const;
    store.dispatch(setFoldNesting('fold-1', round));
    expect(feature(store, 'fold-1')).toMatchObject({ nesting: { ...round, betweenMm: 3 } });

    store.dispatch(setFoldNesting('fold-1', undefined));
    // The key itself is gone: `undefined` would survive as a property that means nothing.
    expect(Object.keys(feature(store, 'fold-1')!)).not.toContain('nesting');

    store.undo();
    expect(feature(store, 'fold-1')).toMatchObject({ nesting: { ...round, betweenMm: 3 } });
  });

  it('refuses a fold round its own piece, or one that is not there', () => {
    const store = storeWithPanel();
    store.dispatch(addFoldLine('part-1', 'fold-1', spine));
    const before = store.getState().document;
    for (const otherPartId of ['part-1', 'nowhere']) {
      store.dispatch(setFoldNesting('fold-1', { layer: 'outer', otherPartId, betweenMm: 0 }));
      expect(store.getState().document).toBe(before);
    }
    for (const betweenMm of [-1, NaN, Infinity]) {
      expect(() =>
        setFoldNesting('fold-1', { layer: 'outer', otherPartId: 'part-1', betweenMm }),
      ).toThrow(RangeError);
    }
  });

  it('changes a marking purpose and a hardware type', () => {
    const store = storeWithPanel();
    store.dispatch(addMarkingLine('part-1', 'mark-1', spine));
    store.dispatch(addHardwareHole('part-1', 'hole-1', { x: 10, y: 10 }, 2));

    store.dispatch(setMarkingPurpose('mark-1', 'skive'));
    store.dispatch(setHardwareType('hole-1', 'eyelet'));

    expect(feature(store, 'mark-1')).toMatchObject({ purpose: 'skive' });
    expect(feature(store, 'hole-1')).toMatchObject({ hardwareType: 'eyelet' });
  });

  it('does nothing to a feature of a different kind', () => {
    const store = storeWithPanel();
    store.dispatch(addFoldLine('part-1', 'fold-1', spine));
    const before = feature(store, 'fold-1');

    // A hardware type on a fold line would be a field no reader expects.
    store.dispatch(setHardwareType('fold-1', 'snap'));

    expect(feature(store, 'fold-1')).toEqual(before);
    expect(Object.keys(feature(store, 'fold-1')!)).not.toContain('hardwareType');
  });
});

describe('what a pocket holds (9.14b)', () => {
  const card = { content: { kind: 'id-1' }, easeMm: 4, fully: false } as const;
  const storeWithStitching = () => {
    const store = storeWithPanel();
    store.dispatch(addDrawnStitchLine('part-1', 'stitch-1', spine));
    return store;
  };

  it('says what a pocket holds, and changes it, each as one undoable step', () => {
    const store = storeWithStitching();
    store.dispatch(setPocketRequirement('stitch-1', card));
    expect(feature(store, 'stitch-1')).toMatchObject({ holds: card });

    const typed = {
      content: { kind: 'size', widthMm: 160, heightMm: 80 },
      easeMm: 2,
      fully: true,
    } as const;
    store.dispatch(setPocketRequirement('stitch-1', typed));
    expect(feature(store, 'stitch-1')).toMatchObject({ holds: typed });

    expect(store.getState().undoLabel).toEqual({ action: 'change-pocket-requirement' });
    store.undo();
    expect(feature(store, 'stitch-1')).toMatchObject({ holds: card });
  });

  it('drops the key when the maker takes the requirement away', () => {
    const store = storeWithStitching();
    store.dispatch(setPocketRequirement('stitch-1', card));
    store.dispatch(setPocketRequirement('stitch-1', undefined));
    expect(Object.keys(feature(store, 'stitch-1')!)).not.toContain('holds');
  });

  it('puts a requirement on stitching only', () => {
    const store = storeWithStitching();
    store.dispatch(addFoldLine('part-1', 'fold-1', spine));
    store.dispatch(setPocketRequirement('fold-1', card));
    expect(Object.keys(feature(store, 'fold-1')!)).not.toContain('holds');
  });
});
