import {
  DocumentStore,
  addCutOut,
  addPart,
  edgesToKeepFrom,
  emptyDocument,
  pathPart,
  rectShape,
  rectanglePart,
  type HoleFromEdge,
} from '@leathercad/document';
import type { CutContour } from '@leathercad/domain';
import { PathOps } from '@leathercad/geometry';
import { describe, expect, it } from 'vitest';

import { createI18n } from '../../shared/i18n.js';
import { edgeName, edgeSides } from './edgeNames.js';

const { t } = createI18n('en');
const at = (x: number, y: number) => ({ x, y });

/** What each edge a hole can follow is called, by number. */
function names(store: DocumentStore, role: CutContour['role'] = 'outer', sourceId = 'outline') {
  const hole = { source: { sourceId } } as HoleFromEdge;
  const { corners, edges } = edgesToKeepFrom(store.getState().document.project, hole);
  const sides = edgeSides(edges, role);
  return Object.fromEntries(edges.map(({ edge }) => [edge, edgeName(edge, corners, sides, t)]));
}

function flap(shape = rectShape(at(0, 0), 100, 60)): DocumentStore {
  const store = new DocumentStore(emptyDocument('doc'));
  store.dispatch(addPart(rectanglePart('flap', 'outline', 'Flap', shape)));
  return store;
}

describe('what an edge is called (9.24b)', () => {
  it('is the side of the piece it is, as the board shows it', () => {
    expect(names(flap())).toEqual({ 0: 'Right', 1: 'Top', 2: 'Left', 3: 'Bottom' });
    // A quarter turn, and the edge numbered 0 is on top.
    const turned = { ...rectShape(at(0, 0), 100, 60), rotation: Math.PI / 2 };
    expect(names(flap(turned))).toEqual({ 0: 'Top', 1: 'Left', 2: 'Bottom', 3: 'Right' });
  });

  it('is the side of the cut-out it is, not the way the leather lies from it', () => {
    const store = flap();
    const window = rectShape(at(30, 20), 20, 10);
    store.dispatch(addCutOut('flap', 'window', { kind: 'shape', shape: window }));
    expect(names(store, 'inner', 'window')).toEqual({
      0: 'Right',
      1: 'Top',
      2: 'Left',
      3: 'Bottom',
    });
  });

  it('is its corners where it is no side of the board, or one of two that are', () => {
    const turned = { ...rectShape(at(0, 0), 100, 60), rotation: Math.PI / 6 };
    expect(names(flap(turned))).toEqual({
      0: 'Corners 1–2',
      1: 'Corners 2–3',
      2: 'Corners 3–4',
      3: 'Corners 4–1',
    });

    // A step down to the left: two edges face up and two left, so none is the top or the left.
    const store = new DocumentStore(emptyDocument('doc'));
    const stepped = [at(0, 0), at(100, 0), at(100, 60), at(50, 60), at(50, 40), at(0, 40)];
    store.dispatch(addPart(pathPart('flap', 'outline', 'Flap', PathOps.polyline(stepped, true))));
    const called = Object.values(names(store));
    expect(called.filter((name) => name.startsWith('Corners'))).toHaveLength(4);
    expect(called.filter((name) => !name.startsWith('Corners')).sort()).toEqual([
      'Bottom',
      'Right',
    ]);
  });
});
