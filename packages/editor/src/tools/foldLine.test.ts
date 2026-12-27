import { addPart, rectanglePart, rectShape } from '@leathercad/document';
import { PathOps, vec } from '@leathercad/geometry';
import { describe, expect, it } from 'vitest';

import { ToolManager } from '../tool.js';
import { createLineTool } from './polylineTool.js';
import { board, pointer } from '../../test/board.js';

let counter = 0;
const nextId = (): string => `id-${(counter += 1)}`;

describe('a fold line drawn across a panel', () => {
  it('lands exactly on the midpoints of the edges it was aimed at', () => {
    // The whole reason 3.3b came first. A bifold's fold must sit dead centre
    // and run edge to edge; drawn by eye it misses both, and before slice 3.9 a
    // drawn path had no numeric editor to correct it with.
    const { store, ctx } = board(
      [addPart(rectanglePart('part-1', 'cut-1', 'Panel', rectShape(vec(0, 0), 100, 60)))],
      { drawAs: () => 'fold' },
    );
    store.select(['cut-1']);
    const tool = createLineTool(nextId);
    const manager = new ToolManager(ctx, tool, [tool]);

    // Half a millimetre off each edge's midpoint — close enough to mean it,
    // far enough to be wrong by hand.
    manager.pointerDown(pointer(vec(49.6, 60.4)));
    manager.pointerDown(pointer(vec(50.3, -0.5)));

    const features = store.getState().document.project.parts[0]!.features;
    expect(features.map((f) => f.kind)).toEqual(['cut-contour', 'fold-line']);

    const fold = features[1]!;
    expect(fold.source.kind).toBe('path');
    const bounds = fold.source.kind === 'path' ? PathOps.bbox(fold.source.path) : null;

    // Exact, not close: these are the snapped edge midpoints, not the clicks.
    expect(bounds).toEqual({ minX: 50, maxX: 50, minY: 0, maxY: 60 });
  });
});
