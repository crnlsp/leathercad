import { addPart, rectShape, rectanglePart } from '@leathercad/document';
import { vec } from '@leathercad/geometry';
import { describe, expect, it } from 'vitest';

import { board, drawnFeature, pointer } from '../../test/board.js';
import { createHardwareTool, type HardwareOptions } from './hardwareTool.js';

const LINE_24 = { name: 'Line 24 snap', widthMm: 15 };

function onAFlap(options: HardwareOptions) {
  const { ctx, store } = board([
    addPart(rectanglePart('flap', 'cut', 'Flap', rectShape(vec(0, 0), 100, 60))),
  ]);
  store.select(['cut']);
  let count = 0;
  return {
    ctx,
    store,
    tool: createHardwareTool(
      () => `hole-${(count += 1)}`,
      () => options,
    ),
  };
}

describe('hardware from the maker’s list (9.3b)', () => {
  it('is placed as itself: its hole, its cap and its name, and drawn so before the click', () => {
    const { ctx, store, tool } = onAFlap({
      diameterMm: 3.5,
      hardwareType: 'snap',
      fastener: LINE_24,
    });
    tool.onPointerMove?.(ctx, pointer(vec(20, 30)));
    expect(tool.buildOverlay?.(ctx).items).toHaveLength(2);
    tool.onPointerDown?.(ctx, pointer(vec(20, 30)));
    expect(drawnFeature(store)).toMatchObject({
      kind: 'hardware-hole',
      name: 'Line 24 snap',
      hardwareType: 'snap',
      fastener: LINE_24,
      source: { shape: { type: 'circle', radius: 1.75 } },
    });
  });

  it('places nothing until its sizes are typed, and says which hardware wants them', () => {
    const { ctx, store, tool } = onAFlap({ unsized: 'Line 20 snap' });
    const before = store.getState().document;
    tool.onPointerMove?.(ctx, pointer(vec(20, 30)));
    expect(tool.buildOverlay?.(ctx).items).toEqual([]);
    tool.onPointerDown?.(ctx, pointer(vec(20, 30)));
    expect(store.getState().document).toBe(before);
    expect(tool.notice?.(ctx)).toEqual({
      code: 'HARDWARE_NOT_SIZED',
      facts: { name: 'Line 20 snap' },
    });
  });

  it('is just a hole when nothing is picked', () => {
    const { ctx, store, tool } = onAFlap({ diameterMm: 4.2, hardwareType: 'rivet' });
    tool.onPointerMove?.(ctx, pointer(vec(20, 30)));
    expect(tool.buildOverlay?.(ctx).items).toHaveLength(1);
    tool.onPointerDown?.(ctx, pointer(vec(20, 30)));
    expect(drawnFeature(store)).toMatchObject({ name: 'Rivet 4.2 mm' });
    expect(drawnFeature(store)).not.toHaveProperty('fastener');
  });
});
