import { MatOps, uniformRadii } from '@leathercad/geometry';
import { describe, expect, it } from 'vitest';

import {
  addPart,
  arcShape,
  circleShape,
  emptyDocument,
  rectShape,
  refusedTransforms,
  shapePart,
  transformFeatures,
  translateFeatures,
} from './commands.js';
import { DocumentStore } from './store.js';

function storeWith(shapes: Parameters<typeof shapePart>[3][]): DocumentStore {
  const store = new DocumentStore(emptyDocument('doc', 'Untitled'));
  shapes.forEach((shape, index) => {
    store.dispatch(addPart(shapePart(`part-${index}`, `feat-${index}`, 'Panel', shape)));
  });
  return store;
}

function shapeOf(store: DocumentStore, index: number): unknown {
  const source = store.getState().document.project.parts[index]?.features[0]?.source;
  return source?.kind === 'shape' ? source.shape : null;
}

describe('translateFeatures', () => {
  it('stores a move on the storage grid, as every user input is (invariant 8)', () => {
    const store = storeWith([rectShape({ x: 10, y: 20 }, 40, 30)]);

    store.dispatch(translateFeatures(['feat-0'], { x: 1.23456789, y: -0.00004 }));

    const shape = shapeOf(store, 0) as { origin: { x: number; y: number } };
    expect(shape.origin.x).toBeCloseTo(11.2346, 12);
    expect(shape.origin.y).toBeCloseTo(20, 12);
  });
});

describe('transformFeatures', () => {
  it('rotates a rectangle through its rotation parameter', () => {
    const store = storeWith([rectShape({ x: 0, y: 0 }, 100, 50)]);

    store.dispatch(transformFeatures(['feat-0'], MatOps.fromRotation(Math.PI / 2)));

    const shape = shapeOf(store, 0) as { rotation: number; width: number };
    expect(shape.rotation).toBeCloseTo(Math.PI / 2, 9);
    expect(shape.width).toBe(100);
  });

  it('leaves an arc untouched under a non-uniform scale', () => {
    const before = arcShape({ x: 10, y: 10 }, 20, 0, Math.PI / 2);
    const store = storeWith([before]);

    store.dispatch(transformFeatures(['feat-0'], MatOps.fromScale(2, 1)));

    expect(shapeOf(store, 0)).toEqual(before);
  });

  it('moves nothing in a mixed selection that part of it refuses, rather than half of it (Q30)', () => {
    const store = storeWith([rectShape({ x: 0, y: 0 }, 100, 50), circleShape({ x: 10, y: 10 }, 5)]);
    const before = store.getState().document;

    store.dispatch(transformFeatures(['feat-0', 'feat-1'], MatOps.fromScale(2, 1)));

    // The circle cannot become an ellipse, so the rectangle does not stretch
    // without it: a stretched piece once left its rivet holes behind, and
    // said so only while the mouse was down.
    expect(store.getState().document).toBe(before);
    expect(shapeOf(store, 1)).toEqual(circleShape({ x: 10, y: 10 }, 5));
  });

  it('reports which features refused, and why', () => {
    const store = storeWith([rectShape({ x: 0, y: 0 }, 100, 50), circleShape({ x: 0, y: 0 }, 5)]);
    const project = store.getState().document.project;

    const refused = refusedTransforms(project, ['feat-0', 'feat-1'], MatOps.fromScale(2, 1));

    expect(refused).toHaveLength(1);
    expect(refused[0]?.featureId).toBe('feat-1');
    expect(refused[0]?.problem).toEqual({
      code: 'WOULD_BECOME_ELLIPSE',
      facts: { shape: 'circle' },
    });
  });

  it('reports nothing when every feature can take the transform', () => {
    const store = storeWith([rectShape({ x: 0, y: 0 }, 100, 50)]);
    const project = store.getState().document.project;

    expect(refusedTransforms(project, ['feat-0'], MatOps.fromRotation(1))).toHaveLength(0);
  });

  it('undoes as one step', () => {
    const store = storeWith([rectShape({ x: 0, y: 0 }, 100, 50)]);

    store.dispatch(transformFeatures(['feat-0'], MatOps.fromRotation(1)));
    store.undo();

    expect((shapeOf(store, 0) as { rotation: number }).rotation).toBe(0);
  });

  it('still transforms drawn paths, which have no parameters to protect', () => {
    // Rule 2: a non-uniform scale flattens a drawn path's arcs to cubics, its
    // roundings apart, rather than refusing. Only parametric shapes are defended.
    const store = new DocumentStore(emptyDocument('doc', 'Untitled'));
    store.dispatch(
      addPart({
        id: 'part-p',
        name: 'Drawn',
        quantity: 1,
        features: [
          {
            id: 'feat-p',
            kind: 'marking-line',
            purpose: 'alignment',
            name: 'Line',
            visible: true,
            locked: false,
            source: {
              kind: 'path',
              path: {
                closed: false,
                segments: [{ kind: 'line', a: { x: 0, y: 0 }, b: { x: 10, y: 0 } }],
              },
            },
          },
        ],
      }),
    );

    store.dispatch(transformFeatures(['feat-p'], MatOps.fromScale(2, 1)));

    const source = store.getState().document.project.parts[0]?.features[0]?.source;
    expect(source?.kind).toBe('path');
    if (source?.kind !== 'path') return;
    const [segment] = source.path.segments;
    expect(segment?.kind === 'line' && segment.b.x).toBeCloseTo(20, 9);
  });

  it('keeps translateFeatures working, as the move case of the same thing', () => {
    const store = storeWith([rectShape({ x: 1, y: 1 }, 10, 10, 0)]);

    store.dispatch(transformFeatures(['feat-0'], MatOps.fromTranslation({ x: 3, y: 4 })));

    expect((shapeOf(store, 0) as { origin: { x: number; y: number } }).origin).toEqual({
      x: 4,
      y: 5,
    });
  });

  it('does not scale corner radii unevenly when a panel is stretched', () => {
    const store = storeWith([rectShape({ x: 0, y: 0 }, 100, 50, 8)]);

    store.dispatch(transformFeatures(['feat-0'], MatOps.fromScale(2, 1)));

    // Nobody wants their 8 mm corners to become ellipses because they widened
    // the panel (geometry.md 4.2 rule 1).
    expect((shapeOf(store, 0) as { radii: { topLeft: number } }).radii).toEqual(uniformRadii(8));
  });
});
