import type { Project } from '@leathercad/domain';
import { PathOps } from '@leathercad/geometry';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  addCutOut,
  addFoldLine,
  addHardwareHole,
  addMarkingLine,
  addMeasurement,
  addPart,
  addStitchHoles,
  addStitchLine,
  addTextLabel,
  emptyDocument,
  flipFeatures,
  rectShape,
  rectanglePart,
  renameFeature,
  setDerivation,
  setFeatureLocked,
  setFoldDirection,
  setFoldHardware,
  setFoldNesting,
  setHardwareType,
  takeHardware,
  setLabelSize,
  setLabelText,
  setMarkingPurpose,
  setMeasurement,
  setPageSetup,
  setPartGrain,
  setPartMirroredPair,
  setPartName,
  setPartQuantity,
  setPartThickness,
  setPartVisible,
  setPocketRequirement,
  setProjectName,
  setShape,
  setSource,
  translateFeatures,
} from './commands.js';
import type { Command } from './document.js';
import { editPathPoint } from './pathPoints.js';
import { DocumentStore } from './store.js';

/** An edit that changes nothing is no edit: *Undo* must always take something back. */

const line = (x1: number, y1: number, x2: number, y2: number) =>
  ({
    kind: 'path',
    path: PathOps.polyline(
      [
        { x: x1, y: y1 },
        { x: x2, y: y2 },
      ],
      false,
    ),
  }) as const;

let store: DocumentStore;
const project = (): Project => store.getState().document.project;

beforeEach(() => {
  store = new DocumentStore(emptyDocument('p', 'Wallet'));
  const add = (command: Command) => store.dispatch(command);
  add(addPart(rectanglePart('back', 'cut', 'Back', rectShape({ x: 0, y: 0 }, 100, 60))));
  add(addPart(rectanglePart('lining', 'lining-cut', 'Lining', rectShape({ x: 0, y: 80 }, 90, 60))));
  add(addCutOut('back', 'slot', { kind: 'shape', shape: rectShape({ x: 60, y: 20 }, 20, 10) }));
  add(addFoldLine('back', 'fold', line(50, 0, 50, 60)));
  add(addMarkingLine('back', 'mark', line(10, 10, 90, 10)));
  add(addHardwareHole('back', 'hole', { x: 20, y: 30 }, 2));
  add(addTextLabel('back', 'label', { x: 30, y: 30 }, 'fold here'));
  add(addStitchLine('back', 'stitch', 'cut'));
  add(addStitchHoles('back', 'holes', 'stitch'));
  add(
    addMeasurement(
      'width',
      'aligned',
      { kind: 'anchor', featureId: 'cut', anchor: 0 },
      { kind: 'anchor', featureId: 'cut', anchor: 1 },
    ),
  );
});

/** Each command that sets something, made anew each time, as the app makes it. */
const SETTERS: Readonly<Record<string, () => Command>> = {
  setProjectName: () => setProjectName('Card holder'),
  setPageSetup: () => setPageSetup('A3', 'landscape'),
  setPartName: () => setPartName('back', 'Outer'),
  setPartQuantity: () => setPartQuantity('back', 3),
  setPartMirroredPair: () => setPartMirroredPair('back', true),
  setPartGrain: () => setPartGrain('back', 45),
  setPartThickness: () => setPartThickness('back', 1.2),
  setPartVisible: () => setPartVisible('back', false),
  renameFeature: () => renameFeature('hole', 'Strap rivet'),
  setShape: () => setShape('cut', rectShape({ x: 0, y: 0 }, 110, 60, 4)),
  setDerivation: () =>
    setDerivation('stitch', {
      type: 'offset',
      distanceMm: 5,
      side: 'inward',
      run: { kind: 'whole' },
    }),
  setSource: () => setSource('stitch', 'slot'),
  setMeasurement: () => setMeasurement('width', { offsetMm: 12, precision: 2 }),
  setLabelText: () => setLabelText('label', 'glue here'),
  setLabelSize: () => setLabelSize('label', 7),
  setFoldDirection: () => setFoldDirection('fold', 'mountain'),
  setFoldHardware: () => setFoldHardware('fold', { name: 'D-ring', insideMm: 60, thicknessMm: 4 }),
  setFoldNesting: () =>
    setFoldNesting('fold', { otherPartId: 'lining', layer: 'outer', betweenMm: 0.5 }),
  setPocketRequirement: () =>
    setPocketRequirement('stitch', { content: { kind: 'id-1' }, easeMm: 2, fully: true }),
  setMarkingPurpose: () => setMarkingPurpose('mark', 'glue-area'),
  setHardwareType: () => setHardwareType('hole', 'snap'),
  takeHardware: () =>
    takeHardware('hole', {
      hardwareType: 'snap',
      radiusMm: 1.75,
      fastener: { name: 'Line 24 snap', widthMm: 15 },
    }),
};

describe('an edit that changes nothing leaves no undo step', () => {
  it.each(Object.keys(SETTERS))('%s, set to what it already is', (name) => {
    const set = SETTERS[name]!;
    const before = project();
    store.dispatch(set());
    const after = store.getState();
    expect(after.document.project, 'the first time is an edit').not.toEqual(before);
    store.dispatch(set());
    expect(store.getState().document).toBe(after.document);
    store.undo();
    expect(project()).toBe(before);
  });

  it('nor does one a locked feature refuses, or one for what is not there', () => {
    store.dispatch(setFeatureLocked(['hole', 'fold', 'label'], true));
    const before = store.getState().document;
    for (const command of [
      renameFeature('hole', 'Strap rivet'),
      setHardwareType('hole', 'snap'),
      setFoldDirection('fold', 'mountain'),
      setLabelText('label', 'glue here'),
      renameFeature('gone', 'Ghost'),
      setPartName('gone', 'Ghost'),
      setPartQuantity('gone', 4),
      setPartVisible('gone', false),
      setPartGrain('back', null),
      setPartThickness('back', null),
      setPartMirroredPair('back', false),
    ]) {
      store.dispatch(command);
      expect(store.getState().document).toBe(before);
    }
  });

  it('nor a flip that lands on itself, unless the grain turned with it', () => {
    store.dispatch(
      addPart(rectanglePart('tab', 'tab-cut', 'Tab', rectShape({ x: 0, y: 200 }, 40, 20))),
    );
    const before = store.getState().document;
    store.dispatch(flipFeatures(['tab-cut'], 'horizontal'));
    expect(store.getState().document).toBe(before);

    store.dispatch(setPartGrain('tab', 30));
    store.dispatch(flipFeatures(['tab-cut'], 'horizontal'));
    expect(project().parts.find((part) => part.id === 'tab')?.grainDeg).toBe(150);
  });

  it('nor a drawn line moved by nothing, or flipped onto itself', () => {
    const before = store.getState().document;
    store.dispatch(translateFeatures(['fold'], { x: 0, y: 0 }));
    store.dispatch(flipFeatures(['fold'], 'horizontal'));
    expect(store.getState().document).toBe(before);
    store.dispatch(translateFeatures(['fold'], { x: 1, y: 0 }));
    expect(store.getState().document).not.toBe(before);
  });

  it('nor a point moved to where it is', () => {
    const before = store.getState().document;
    const move = (y: number) =>
      editPathPoint({ kind: 'move', featureId: 'mark', vertex: 1, to: { x: 90, y } });
    store.dispatch(move(10));
    expect(store.getState().document).toBe(before);
    store.dispatch(move(12));
    expect(store.getState().document).not.toBe(before);
  });

  it('and a redo is kept, since nothing was done after the undo', () => {
    store.dispatch(renameFeature('hole', 'Strap rivet'));
    store.undo();
    store.dispatch(renameFeature('hole', 'Rivet 4 mm'));
    expect(store.getState().canRedo).toBe(true);
  });

  it('whatever command hands back the same project in a new document', () => {
    const rewrapped: Command = {
      label: { action: 'rename' },
      apply: (document) => ({ project: document.project }),
    };
    const before = store.getState().document;
    store.dispatch(rewrapped);
    expect(store.getState().document).toBe(before);
    store.begin({ action: 'move' });
    store.preview(rewrapped);
    store.commit();
    expect(store.getState().document).toBe(before);
    expect(store.getState().undoLabel).not.toEqual({ action: 'move' });
  });
});
