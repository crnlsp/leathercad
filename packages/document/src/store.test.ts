import { ResourceLimitError } from '@leathercad/core';
import { DEFAULT_SETTINGS, ORIENTATIONS, PAPER_NAMES } from '@leathercad/domain';
import { uniformRadii } from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  addPart,
  deleteFeatures,
  deletePart,
  emptyDocument,
  rectShape,
  rectanglePart,
  renameFeature,
  setPartName,
  setPartQuantity,
  setPartVisible,
  setPageSetup,
  setProjectName,
  setShape,
  translateFeatures,
} from './commands.js';
import type { Command, Document } from './document.js';
import { DocumentStore } from './store.js';

function docWithRect(): Document {
  const document = emptyDocument('proj');
  return addPart(
    rectanglePart('part-1', 'feat-1', 'Panel', rectShape({ x: 0, y: 0 }, 100, 50)),
  ).apply(document);
}

/** Every command the store can be given, for the universal round-trip test. */
const commandArb: fc.Arbitrary<Command> = fc.oneof(
  fc.constant(deleteFeatures(['feat-1'])),
  fc.constant(renameFeature('feat-1', 'Renamed')),
  fc.constant(setShape('feat-1', rectShape({ x: 5, y: 5 }, 40, 30, 4))),
  fc
    .tuple(
      fc.double({ min: -100, max: 100, noNaN: true }),
      fc.double({ min: -100, max: 100, noNaN: true }),
    )
    .map(([x, y]) => translateFeatures(['feat-1'], { x, y })),
  fc.constant(
    addPart(rectanglePart('part-2', 'feat-2', 'Second', rectShape({ x: 0, y: 0 }, 10, 10))),
  ),
  fc
    .tuple(fc.constantFrom(...PAPER_NAMES), fc.constantFrom(...ORIENTATIONS))
    .map(([paper, orientation]) => setPageSetup(paper, orientation)),
);

describe('undo', () => {
  it('restores the previous document exactly, for every command', () => {
    // One property covering every command that will ever be written. This is
    // the reason history is snapshots rather than hand-written inverses: each
    // inverse would be a fresh chance to corrupt state hours later.
    fc.assert(
      fc.property(commandArb, (cmd) => {
        const store = new DocumentStore(docWithRect());
        const before = store.getState().document;

        store.dispatch(cmd);
        store.undo();

        return store.getState().document === before;
      }),
    );
  });

  it('redo returns to the state after the command', () => {
    fc.assert(
      fc.property(commandArb, (cmd) => {
        const store = new DocumentStore(docWithRect());
        store.dispatch(cmd);
        const after = store.getState().document;

        store.undo();
        store.redo();

        return store.getState().document === after;
      }),
    );
  });

  it('never mutates the document it was given', () => {
    fc.assert(
      fc.property(commandArb, (cmd) => {
        const original = docWithRect();
        const snapshot = JSON.stringify(original);
        cmd.apply(original);
        return JSON.stringify(original) === snapshot;
      }),
    );
  });

  it('does nothing when there is no history', () => {
    const store = new DocumentStore(docWithRect());
    const before = store.getState().document;
    store.undo();
    expect(store.getState().document).toBe(before);
    expect(store.getState().canUndo).toBe(false);
  });

  it('a new command clears the redo stack', () => {
    const store = new DocumentStore(docWithRect());
    store.dispatch(renameFeature('feat-1', 'A'));
    store.undo();
    expect(store.getState().canRedo).toBe(true);

    store.dispatch(renameFeature('feat-1', 'B'));
    expect(store.getState().canRedo).toBe(false);
  });

  it('reports what will be undone', () => {
    const store = new DocumentStore(docWithRect());
    store.dispatch(deleteFeatures(['feat-1']));
    // Names what went, so the undo menu says what it will bring back.
    expect(store.getState().undoLabel).toMatchObject({ action: 'delete', name: 'Outline' });
  });

  it('a no-op command earns no history entry', () => {
    // Deleting nothing should not consume a press of undo.
    const store = new DocumentStore(docWithRect());
    store.dispatch(deleteFeatures([]));
    expect(store.getState().canUndo).toBe(false);
  });

  it('caps history rather than growing without bound', () => {
    const store = new DocumentStore(docWithRect());
    for (let i = 0; i < DocumentStore.HISTORY_LIMIT + 50; i++) {
      store.dispatch(renameFeature('feat-1', `name-${i}`));
    }
    let depth = 0;
    while (store.getState().canUndo) {
      store.undo();
      depth++;
      if (depth > DocumentStore.HISTORY_LIMIT + 10) break;
    }
    expect(depth).toBeLessThanOrEqual(DocumentStore.HISTORY_LIMIT);
  });
});

describe('transactions', () => {
  it('says while a transaction is open, so nothing snapshots a half-finished drag (5.3b)', () => {
    const store = new DocumentStore(docWithRect());
    expect(store.getState().inTransaction).toBe(false);

    store.begin({ action: 'move' });
    expect(store.getState().inTransaction).toBe(true);
    store.preview(translateFeatures(['feat-1'], { x: 5, y: 0 }));
    expect(store.getState().inTransaction).toBe(true);
    store.commit();
    expect(store.getState().inTransaction).toBe(false);

    store.begin({ action: 'move' });
    store.rollback();
    expect(store.getState().inTransaction).toBe(false);
  });

  it('keeps the document from before a gesture as the committed one, for what must not write a preview', () => {
    const store = new DocumentStore(docWithRect());
    const before = store.getState().document;
    expect(store.committedDocument).toBe(before);

    store.begin({ action: 'move' });
    store.preview(translateFeatures(['feat-1'], { x: 5, y: 0 }));
    expect(store.getState().document).not.toBe(before);
    expect(store.committedDocument).toBe(before);

    store.commit();
    expect(store.committedDocument).toBe(store.getState().document);
    expect(store.committedDocument).not.toBe(before);
  });

  it('collapses a drag into a single undo step', () => {
    // Without this, one drag of a rectangle would need three hundred presses
    // of undo to reverse.
    const store = new DocumentStore(docWithRect());
    const start = store.getState().document;

    store.begin({ action: 'move' });
    for (let i = 1; i <= 50; i++) {
      store.preview(translateFeatures(['feat-1'], { x: i, y: 0 }));
    }
    store.commit();

    expect(store.getState().canUndo).toBe(true);
    store.undo();
    expect(store.getState().document).toBe(start);
    expect(store.getState().canUndo).toBe(false);
  });

  it('each preview replaces the last rather than accumulating', () => {
    const store = new DocumentStore(docWithRect());
    store.begin({ action: 'move' });
    store.preview(translateFeatures(['feat-1'], { x: 10, y: 0 }));
    store.preview(translateFeatures(['feat-1'], { x: 30, y: 0 }));
    store.commit();

    const shape = store.getState().document.project.parts[0]!.features[0]!.source;
    expect(shape.kind).toBe('shape');
    if (shape.kind === 'shape' && shape.shape.type === 'rect') {
      // 30, not 40: previews apply to the state at the start of the drag.
      expect(shape.shape.origin.x).toBe(30);
    }
  });

  it('rollback restores the state before the drag', () => {
    const store = new DocumentStore(docWithRect());
    const start = store.getState().document;

    store.begin({ action: 'move' });
    store.preview(translateFeatures(['feat-1'], { x: 25, y: 25 }));
    store.rollback();

    expect(store.getState().document).toBe(start);
    expect(store.getState().canUndo).toBe(false);
  });

  it('undo during a transaction cancels it, matching Escape', () => {
    const store = new DocumentStore(docWithRect());
    const start = store.getState().document;
    store.begin({ action: 'move' });
    store.preview(translateFeatures(['feat-1'], { x: 25, y: 0 }));
    store.undo();
    expect(store.getState().document).toBe(start);
  });

  it('a transaction that changed nothing leaves no history', () => {
    const store = new DocumentStore(docWithRect());
    store.begin({ action: 'move' });
    store.commit();
    expect(store.getState().canUndo).toBe(false);
  });

  it('a preview with no transaction open changes nothing', () => {
    // A gesture that undo cancelled keeps moving the pointer: its previews must
    // not each become a step of history, applied onto one another.
    const store = new DocumentStore(docWithRect());
    const start = store.getState().document;
    store.preview(renameFeature('feat-1', 'Direct'));
    expect(store.getState().document).toBe(start);
    expect(store.getState().canUndo).toBe(false);
  });

  it('a drag that undo cancelled stays cancelled while the pointer keeps moving', () => {
    const store = new DocumentStore(docWithRect());
    const start = store.getState().document;
    store.begin({ action: 'move' });
    store.preview(translateFeatures(['feat-1'], { x: 5, y: 0 }));
    store.undo();
    for (let i = 6; i <= 15; i++) store.preview(translateFeatures(['feat-1'], { x: i, y: 0 }));
    store.commit();

    expect(store.getState().document).toBe(start);
    expect(store.getState().canUndo).toBe(false);
  });

  describe('a gesture held with no button down (U.37)', () => {
    const moved = (x: number) => translateFeatures(['feat-1'], { x, y: 0 });
    const holding = () => {
      const store = new DocumentStore(docWithRect());
      const before = store.getState().document;
      store.begin(moved(0).label);
      store.hold();
      store.preview(moved(5));
      return { store, before, shown: store.getState().document };
    };

    it('is the committed document as it is shown, and the step an Undo names', () => {
      const { store, before, shown } = holding();
      expect(shown).not.toBe(before);
      expect(store.committedDocument).toBe(shown);
      expect(store.getState()).toMatchObject({ canUndo: true, undoLabel: { action: 'move' } });
      store.preview(moved(9));
      expect(store.committedDocument).toBe(store.getState().document);
    });

    it('is given up by rollback alone', () => {
      const { store, before } = holding();
      store.rollback();
      expect(store.committedDocument).toBe(before);
      expect(store.getState().canUndo).toBe(false);
    });

    it('is taken back by Undo, and Redo brings it again', () => {
      const { store, before, shown } = holding();
      store.undo();
      expect(store.getState().document).toBe(before);
      store.redo();
      expect(store.getState().document).toBe(shown);
    });

    it('is kept as its own step by a command, or by another gesture, whatever comes', () => {
      fc.assert(
        fc.property(commandArb, fc.boolean(), (next, asGesture) => {
          const { store, before, shown } = holding();
          if (asGesture) {
            store.begin(next.label);
            store.preview(next);
            store.rollback();
          } else {
            store.dispatch(next);
            if (store.getState().document !== shown) store.undo();
          }
          expect(store.getState().document).toBe(shown);
          store.undo();
          expect(store.getState().document).toBe(before);
        }),
      );
    });

    it('that has changed nothing leaves no history, and Undo takes the step before', () => {
      const store = new DocumentStore(docWithRect());
      const before = store.getState().document;
      store.dispatch(moved(3));
      store.begin(moved(0).label);
      store.hold();
      store.undo();
      expect(store.getState().document).toBe(before);
    });
  });

  it('a command during a drag cancels the drag, then applies to what was there before it', () => {
    const store = new DocumentStore(docWithRect());
    const start = store.getState().document;
    store.begin({ action: 'move' });
    store.preview(translateFeatures(['feat-1'], { x: 25, y: 0 }));
    store.dispatch(deleteFeatures(['feat-1']));
    // The pointer keeps moving, then lets go.
    store.preview(translateFeatures(['feat-1'], { x: 30, y: 0 }));
    store.commit();

    expect(store.getState().document.project.parts[0]!.features).toHaveLength(0);
    store.undo();
    expect(store.getState().document).toBe(start);
    expect(store.getState().canUndo).toBe(false);
  });

  it('redo during a drag cancels the drag, and never records the preview', () => {
    const store = new DocumentStore(docWithRect());
    store.dispatch(renameFeature('feat-1', 'Renamed'));
    store.undo();
    const start = store.getState().document;

    store.begin({ action: 'move' });
    store.preview(translateFeatures(['feat-1'], { x: 25, y: 0 }));
    store.redo();
    store.undo();

    expect(store.getState().document).toBe(start);
    expect(store.getState().canUndo).toBe(false);
  });

  it('never makes more undo steps than commits and commands, in any order of gesture events', () => {
    type Step =
      | { readonly kind: 'begin' | 'commit' | 'rollback' | 'undo' | 'redo' | 'dispatch' }
      | { readonly kind: 'preview'; readonly dx: number };
    const stepArb: fc.Arbitrary<Step> = fc.oneof(
      fc.constantFrom<Step>(
        { kind: 'begin' },
        { kind: 'commit' },
        { kind: 'rollback' },
        { kind: 'undo' },
        { kind: 'redo' },
        { kind: 'dispatch' },
      ),
      fc.integer({ min: 1, max: 50 }).map((dx): Step => ({ kind: 'preview', dx })),
    );

    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 40 }), (steps) => {
        const store = new DocumentStore(docWithRect());
        const start = store.getState().document;
        let recorded = 0;
        let renames = 0;
        for (const step of steps) {
          switch (step.kind) {
            case 'begin':
              store.begin({ action: 'move' });
              break;
            case 'preview':
              store.preview(translateFeatures(['feat-1'], { x: step.dx, y: 0 }));
              break;
            case 'commit':
              if (store.inTransaction) recorded++;
              store.commit();
              break;
            case 'dispatch':
              recorded++;
              store.dispatch(renameFeature('feat-1', `Name ${String(++renames)}`));
              break;
            default:
              store[step.kind]();
          }
        }
        store.rollback();

        let undos = 0;
        while (store.getState().canUndo) {
          store.undo();
          undos++;
        }
        // A redo can bring back at most what was recorded, so the history can
        // never hold more steps than the gestures and commands that made them.
        expect(undos).toBeLessThanOrEqual(recorded);
        expect(store.getState().document).toBe(start);
      }),
    );
  });
});

describe('structural sharing', () => {
  it('leaves untouched parts identical by reference', () => {
    // This is what makes evaluation memoisation work: an unchanged feature is
    // literally the same object, so its cached path stays valid.
    let document = docWithRect();
    document = addPart(
      rectanglePart('part-2', 'feat-2', 'Other', rectShape({ x: 0, y: 0 }, 10, 10)),
    ).apply(document);

    const store = new DocumentStore(document);
    const firstPartBefore = store.getState().document.project.parts[0];

    store.dispatch(renameFeature('feat-2', 'Changed'));

    expect(store.getState().document.project.parts[0]).toBe(firstPartBefore);
  });
});

describe('selection', () => {
  it('is remembered per history step', () => {
    const store = new DocumentStore(docWithRect());
    store.select(['feat-1']);
    store.dispatch(deleteFeatures(['feat-1']));
    store.undo();
    // Undoing a delete brings the feature back, still selected.
    expect([...store.getState().selection.features]).toEqual(['feat-1']);
  });

  it('drops what an edit hid, so Delete cannot act on it unseen (Q14)', () => {
    const store = new DocumentStore(docWithRect());
    store.select(['feat-1']);

    store.dispatch(setPartVisible('part-1', false));

    expect(store.getState().selection.features.size).toBe(0);
    // Undo brings the part back, and with it the selection it had.
    store.undo();
    expect([...store.getState().selection.features]).toEqual(['feat-1']);
  });

  it('keeps a hidden feature picked from the panel through later edits', () => {
    // Picking a hidden feature in the parts panel is how it is shown again, so
    // an unrelated edit must not take it away.
    const store = new DocumentStore(docWithRect());
    store.dispatch(setPartVisible('part-1', false));
    store.select(['feat-1']);

    store.dispatch(renameFeature('feat-1', 'Back'));

    expect([...store.getState().selection.features]).toEqual(['feat-1']);
  });

  it('drops what an edit removed, and a part that is gone', () => {
    const store = new DocumentStore(docWithRect());
    store.selectParts(['part-1']);
    store.dispatch(deletePart('part-1'));
    expect(store.getState().selection.parts.size).toBe(0);
  });

  it('drops what a gesture hid when the gesture is committed', () => {
    const store = new DocumentStore(docWithRect());
    store.select(['feat-1']);
    store.begin({ action: 'hide', count: 1 });
    store.preview(setPartVisible('part-1', false));
    store.commit();
    expect(store.getState().selection.features.size).toBe(0);
  });

  it('a refused command leaves the selection as it was, though its ids are then selected (QA F7)', () => {
    // As an import refused for its sheets: the pieces it would have made are selected after it.
    const store = new DocumentStore(docWithRect(), (document) => {
      if (document.project.parts.length > 1) throw new ResourceLimitError('pages', 1001);
    });
    store.selectParts(['part-1']);
    store.dispatch(
      addPart(rectanglePart('part-2', 'feat-2', 'Second', rectShape({ x: 0, y: 0 }, 10, 10))),
    );
    store.selectParts(['part-2']);
    store.select(['feat-2']);
    expect(store.getState().resourceLimit?.resource).toBe('pages');
    expect([...store.getState().selection.parts]).toEqual(['part-1']);
    expect(store.getState().selection.features.size).toBe(0);
  });

  it('selects only what the document holds', () => {
    const store = new DocumentStore(docWithRect());
    store.select(['feat-1', 'gone']);
    expect([...store.getState().selection.features]).toEqual(['feat-1']);
  });

  it('does not consume a step of undo on its own', () => {
    // An accidental click must not cost the user their undo history.
    const store = new DocumentStore(docWithRect());
    store.select(['feat-1']);
    store.clearSelection();
    expect(store.getState().canUndo).toBe(false);
  });
});

describe('reset', () => {
  it('replaces the document and discards history', () => {
    // Opening a file is not an edit. Letting Ctrl+Z walk from the newly
    // opened project back into the previous one would be worse than useless.
    const store = new DocumentStore(docWithRect());
    store.dispatch(renameFeature('feat-1', 'Changed'));
    expect(store.getState().canUndo).toBe(true);

    store.reset(emptyDocument('other'));

    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().canRedo).toBe(false);
    expect(store.getState().document.project.parts).toHaveLength(0);
    expect(store.getState().selection.features.size).toBe(0);
  });

  it('abandons an open transaction', () => {
    const store = new DocumentStore(docWithRect());
    store.begin({ action: 'move' });
    store.preview(translateFeatures(['feat-1'], { x: 10, y: 0 }));
    store.reset(emptyDocument('other'));
    expect(store.inTransaction).toBe(false);
  });

  it('tells its reset listeners, and only on a reset (Q39)', () => {
    // A tool half through a gesture belongs to the document that was replaced.
    const store = new DocumentStore(docWithRect());
    let resets = 0;
    const stop = store.onReset(() => resets++);

    store.dispatch(renameFeature('feat-1', 'A'));
    expect(resets).toBe(0);
    store.reset(emptyDocument('other'));
    expect(resets).toBe(1);

    stop();
    store.reset(emptyDocument('again'));
    expect(resets).toBe(1);
  });
});

describe('onHistory', () => {
  it('reports each edit with its label, each undo and redo, and nothing else', () => {
    const store = new DocumentStore(docWithRect());
    const seen: string[] = [];
    const stop = store.onHistory((event) =>
      seen.push(event.kind === 'edit' ? `edit ${event.label.action}` : event.kind),
    );

    store.dispatch(renameFeature('feat-1', 'A'));
    store.begin({ action: 'move' });
    store.preview(translateFeatures(['feat-1'], { x: 1, y: 0 }));
    expect(seen).toEqual(['edit rename']); // a drag's preview is not a step
    store.commit();
    store.select(['feat-1']); // nor is a selection
    store.undo();
    store.redo();
    store.dispatch({ label: { action: 'rename' }, apply: (d) => d }); // a no-op earns no history
    expect(seen).toEqual(['edit rename', 'edit move', 'undo', 'redo']);

    stop();
    store.undo();
    expect(seen).toHaveLength(4);
  });
});

describe('subscribe', () => {
  it('notifies on change and stops after unsubscribe', () => {
    const store = new DocumentStore(docWithRect());
    let calls = 0;
    const stop = store.subscribe(() => calls++);

    store.dispatch(renameFeature('feat-1', 'A'));
    expect(calls).toBe(1);

    stop();
    store.dispatch(renameFeature('feat-1', 'B'));
    expect(calls).toBe(1);
  });
});

describe('deleteFeatures', () => {
  it('keeps a part left with no features', () => {
    // ADR 0009: a part carries a name and a quantity the user gave it, so it
    // goes only when the part itself is deleted, never as a side effect.
    const store = new DocumentStore(docWithRect());
    store.dispatch(deleteFeatures(['feat-1']));
    expect(store.getState().document.project.parts).toHaveLength(1);
    expect(store.getState().document.project.parts[0]!.features).toEqual([]);
  });
});

describe('setProjectName', () => {
  it('renames the project, which the file name and PDF footer both use', () => {
    const store = new DocumentStore(docWithRect());
    store.dispatch(setProjectName('Bifold wallet'));
    expect(store.getState().document.project.name).toBe('Bifold wallet');
  });
});

describe('the paper (6.4a, 7.4a)', () => {
  it('chooses paper and orientation as one undoable step', () => {
    const store = new DocumentStore(docWithRect());
    store.dispatch(setPageSetup('A3', 'landscape'));

    const { settings } = store.getState().document.project;
    expect([settings.paper, settings.orientation]).toEqual(['A3', 'landscape']);
    expect(store.getState().undoLabel).toEqual({ action: 'change-paper' });
    store.undo();
    expect(store.getState().document.project.settings).toEqual(DEFAULT_SETTINGS);
    expect(store.getState().canUndo).toBe(false);
    store.redo();
    expect(store.getState().document.project.settings.orientation).toBe('landscape');
  });

  it('turns the paper alone, still one step', () => {
    const store = new DocumentStore(docWithRect());
    store.dispatch(setPageSetup('A4', 'landscape'));
    expect(store.getState().document.project.settings.paper).toBe('A4');
    store.undo();
    expect(store.getState().document.project.settings).toEqual(DEFAULT_SETTINGS);
  });

  it('earns no history for choosing what is already chosen', () => {
    // A4 portrait is the default: picking it again is not a change, and must
    // not make a clean project unsaved.
    const store = new DocumentStore(docWithRect());
    const before = store.getState().document;
    store.dispatch(setPageSetup('A4', 'portrait'));
    expect(store.getState().document).toBe(before);
    expect(store.getState().canUndo).toBe(false);
  });

  it('keeps every other setting, including ones a newer build wrote', () => {
    // Settings are a loose object (5.2): a field this build does not know
    // survives an ordinary edit next to it.
    const base = docWithRect();
    const withUnknown = {
      ...base,
      project: {
        ...base.project,
        settings: { ...base.project.settings, gridSpacingMm: 5, futureField: 'kept' },
      },
    };
    const store = new DocumentStore(withUnknown);
    store.dispatch(setPageSetup('Letter', 'landscape'));

    expect(store.getState().document.project.settings).toEqual({
      ...withUnknown.project.settings,
      paper: 'Letter',
      orientation: 'landscape',
    });
  });
});

describe('part commands', () => {
  it('renames a part', () => {
    const store = new DocumentStore(docWithRect());
    store.dispatch(setPartName('part-1', 'Card holder'));
    expect(store.getState().document.project.parts[0]!.name).toBe('Card holder');
  });

  it('refuses a quantity below one', () => {
    // A part you cut zero of is a part you should delete instead.
    const store = new DocumentStore(docWithRect());
    store.dispatch(setPartQuantity('part-1', 0));
    expect(store.getState().document.project.parts[0]!.quantity).toBe(1);
    store.dispatch(setPartQuantity('part-1', -5));
    expect(store.getState().document.project.parts[0]!.quantity).toBe(1);
  });

  it('rounds a fractional quantity', () => {
    const store = new DocumentStore(docWithRect());
    store.dispatch(setPartQuantity('part-1', 2.6));
    expect(store.getState().document.project.parts[0]!.quantity).toBe(3);
  });
});

describe('setShape', () => {
  it('replaces the parameters, leaving the feature identity intact', () => {
    const store = new DocumentStore(docWithRect());
    const before = store.getState().document.project.parts[0]!.features[0]!;

    store.dispatch(setShape('feat-1', rectShape({ x: 0, y: 0 }, 105, 75, 8)));

    const after = store.getState().document.project.parts[0]!.features[0]!;
    expect(after.id).toBe(before.id);
    expect(after.kind).toBe('cut-contour');
    if (after.source.kind === 'shape' && after.source.shape.type === 'rect') {
      expect(after.source.shape.width).toBe(105);
      expect(after.source.shape.radii).toEqual(uniformRadii(8));
    }
  });
});

describe('translateFeatures', () => {
  it('moves a parametric shape by its parameters, keeping it editable', () => {
    // Transforming the generated path instead would quietly demote the
    // rectangle to a polyline and lose numeric width editing.
    const store = new DocumentStore(docWithRect());
    store.dispatch(translateFeatures(['feat-1'], { x: 10, y: -5 }));

    const source = store.getState().document.project.parts[0]!.features[0]!.source;
    expect(source.kind).toBe('shape');
    if (source.kind === 'shape' && source.shape.type === 'rect') {
      expect(source.shape.origin).toEqual({ x: 10, y: -5 });
      expect(source.shape.width).toBe(100);
      expect(source.shape.radii).toEqual(uniformRadii(0));
    }
  });
});
