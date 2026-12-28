import {
  type DocumentStore,
  addCutOut,
  addFeature,
  addFoldLine,
  addHardwareHole,
  addPart,
  deleteFeatures,
  mirrorAcrossFold,
  placeHardwareFromEdge,
  rectShape,
  rectanglePart,
  setFastener,
  type Command,
} from '@leathercad/document';
import { evaluate, validate } from '@leathercad/domain';
import { polyline, type Vec2 } from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import type { Clearance, MoveReadout } from '../distances.js';
import { ToolManager, type KeyInput } from '../tool.js';
import { createSelectTool } from './selectTool.js';
import { board, pointer } from '../../test/board.js';

/**
 * 3.17: a move says how far it went and how near the edges it is
 * (smart-guides spec §7, §11). The key fob's strap, 140 × 26 with round ends
 * and its fold at x = 70, a 4 mm rivet on it and its counterpart mirrored
 * across the fold. At 4 px/mm.
 */
function keyFob(at: Vec2 = { x: 30, y: 13 }, extra: Command[] = []) {
  const moved: MoveReadout[] = [];
  const { store, ctx } = board(
    [
      addPart(rectanglePart('strap', 'strap-cut', 'Strap', rectShape({ x: 0, y: 0 }, 140, 26, 13))),
      addFoldLine('strap', 'fold', {
        kind: 'path',
        path: polyline([
          { x: 70, y: 0 },
          { x: 70, y: 26 },
        ]),
      }),
      addHardwareHole('strap', 'rivet', at, 2),
      mirrorAcrossFold(['rivet'], ['rivet-b'], 'fold'),
      ...extra,
    ],
    {
      distanceWords: (mm) => `${mm.toFixed(1)} mm`,
      moved: (readout) => moved.push(readout),
    },
  );
  const tool = createSelectTool();
  return { store, manager: new ToolManager(ctx, tool, [tool]), moved };
}

/** Pressed on the rivet's rim at 0°, then carried by `by` with Ctrl held: exactly that far. */
function carry(manager: ToolManager, rivet: Vec2, by: Vec2, release = true): void {
  const from = { x: rivet.x + 2, y: rivet.y };
  manager.pointerDown(pointer(from));
  for (let step = 1; step <= 4; step++) {
    const t = step / 4;
    manager.pointerMove(pointer({ x: from.x + by.x * t, y: from.y + by.y * t }, { ctrlKey: true }));
  }
  if (release)
    manager.pointerUp(pointer({ x: from.x + by.x, y: from.y + by.y }, { ctrlKey: true }));
}

/** What Problems lists of the rivet and its counterpart, in a clearance's words. */
function listed(store: DocumentStore): Omit<Clearance, 'clearanceMm'> {
  const problems = validate(evaluate(store.getState().document.project))
    .filter((d) => d.featureId === 'rivet' || d.featureId === 'rivet-b')
    .map((d) => d.problem);
  const codes = problems.map(({ code }) => code);
  const verdict = codes.includes('OUTSIDE_PART')
    ? 'off'
    : codes.includes('HOLE_TOO_CLOSE_TO_EDGE')
      ? 'too-close'
      : 'clear';
  const over = problems.flatMap((p) =>
    p.code === 'HARDWARE_OVERHANGS' ? [p.facts.overhangMm] : [],
  );
  return { verdict, overhangMm: Math.max(0, ...over) };
}

/** The rivet's hardware, this wide: its counterpart's too. */
const cap = (widthMm: number) => setFastener('rivet', { name: 'Snap', widthMm });

describe('live distances and clearance (3.17)', () => {
  it('warns while moving exactly when Problems lists the rivet after the drop', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -45, max: 40, noNaN: true }),
        fc.double({ min: -16, max: 16, noNaN: true }),
        fc.option(fc.double({ min: 4, max: 24, noNaN: true })),
        (dx, dy, widthMm) => {
          // Far enough for a press to become a drag.
          fc.pre(Math.hypot(dx, dy) > 1);
          const { store, manager, moved } = keyFob(
            undefined,
            widthMm === null ? [] : [cap(widthMm)],
          );
          carry(manager, { x: 30, y: 13 }, { x: dx, y: dy }, false);
          const live = manager.readout();
          manager.pointerUp(pointer({ x: 32 + dx, y: 13 + dy }, { ctrlKey: true }));

          expect(live?.clearance).toMatchObject(listed(store));
          expect(moved).toEqual([live]);
        },
      ),
    );
  });

  it('turns the clearance to a warning where the rim comes within 1.5 mm of the edge', () => {
    // The strap's top edge is at y = 26; the rivet's rim is 2 mm above its centre.
    const near = keyFob();
    carry(near.manager, { x: 30, y: 13 }, { x: 0, y: 9.6 });
    expect(near.moved[0]?.clearance?.verdict).toBe('too-close');
    expect(near.moved[0]?.clearance?.clearanceMm).toBeCloseTo(1.4, 9);

    const clear = keyFob();
    carry(clear.manager, { x: 30, y: 13 }, { x: 0, y: 9.4 });
    expect(clear.moved[0]?.clearance?.verdict).toBe('clear');
    expect(clear.moved[0]?.clearance?.clearanceMm).toBeCloseTo(1.6, 9);
  });

  it('says how far the cap hangs over the edge, from where it is level with it (9.23b)', () => {
    // 14.3 mm across, so level with the top edge, y = 26, from a centre at 18.85.
    const over = (up: number) => {
      const { manager, moved } = keyFob(undefined, [cap(14.3)]);
      carry(manager, { x: 30, y: 13 }, { x: 0, y: up });
      return moved[0]?.clearance;
    };
    expect(over(5.85)).toMatchObject({ verdict: 'clear', overhangMm: 0 });
    expect(over(5.95)?.overhangMm).toBeCloseTo(0.1, 9);
    expect(over(5.95)?.verdict).toBe('clear');
    // Its hole is too near as well by then, and both are said; off, its hole alone.
    expect(over(9.6)?.verdict).toBe('too-close');
    expect(over(9.6)?.overhangMm).toBeCloseTo(3.75, 9);
    expect(over(12)).toMatchObject({ verdict: 'off', overhangMm: 0 });
  });

  it('judges a hole placed from the edge of a cut-out that is moved, cap and all (9.24a)', () => {
    // 6 mm above a window 20 × 4: at y = 16, and with the window as it is moved up.
    const place = { edge: 1, insetMm: 6, along: { from: 'middle', offsetMm: 0 } } as const;
    const { store, manager, moved } = keyFob(undefined, [
      deleteFeatures(['rivet', 'rivet-b']),
      addCutOut('strap', 'window', { kind: 'shape', shape: rectShape({ x: 20, y: 6 }, 20, 4) }),
      addFeature('strap', {
        ...{ id: 'rivet', name: 'Snap 4 mm', visible: true, locked: false },
        kind: 'hardware-hole',
        hardwareType: 'snap',
        source: {
          kind: 'derived',
          sourceId: 'window',
          op: { type: 'from-edge', radiusMm: 2, ...place },
        },
      }),
      cap(9),
    ]);
    // By a corner, so that it goes exactly this far.
    const [from, up] = [{ x: 40, y: 6 }, 6];
    manager.pointerDown(pointer(from));
    for (const y of [2, 4, up])
      manager.pointerMove(pointer({ x: from.x, y: from.y + y }, { ctrlKey: true }));
    const live = manager.readout();
    manager.pointerUp(pointer({ x: from.x, y: from.y + up }, { ctrlKey: true }));

    // Its centre at y = 22, 4 mm from the top edge and 6 mm from the window's.
    expect(live?.clearance?.clearanceMm).toBeCloseTo(2, 9);
    expect(live?.clearance?.overhangMm).toBeCloseTo(0.5, 9);
    expect(live?.clearance).toMatchObject(listed(store));
    expect(moved).toEqual([live]);
  });

  it('moves, lines up and measures a hole kept from an edge as it does a free one (9.24b)', () => {
    // Another rivet to line up with, and the pointer's own way there: no Ctrl held.
    const other = addHardwareHole('strap', 'other', { x: 50, y: 8 }, 2);
    const dragged = (extra: Command[], by: Vec2, ctrlKey: boolean) => {
      const { store, manager, moved } = keyFob(undefined, [other, ...extra]);
      const from = { x: 32, y: 13 };
      const to = { x: from.x + by.x, y: from.y + by.y };
      manager.pointerDown(pointer(from));
      manager.pointerMove(pointer({ x: from.x + by.x / 2, y: from.y + by.y / 2 }, { ctrlKey }));
      manager.pointerMove(pointer(to, { ctrlKey }));
      const overlay = manager.overlay().items.length;
      manager.pointerUp(pointer(to, { ctrlKey }));
      return { store, readout: moved[0], overlay };
    };
    const centre = (store: DocumentStore): Vec2 => {
      const entry = evaluate(store.getState().document.project)
        .parts.flatMap((part) => part.features)
        .find(({ feature }) => feature.id === 'rivet');
      const arc = entry?.ok === true ? entry.path.segments[0] : undefined;
      if (arc?.kind !== 'arc') throw new Error('no rivet');
      return arc.centre;
    };
    fc.assert(
      fc.property(
        fc.integer({ min: -25, max: 35 }),
        fc.integer({ min: -14, max: 14 }),
        fc.boolean(),
        (dx, dy, ctrlKey) => {
          fc.pre(Math.hypot(dx, dy) > 3);
          const free = dragged([], { x: dx, y: dy }, ctrlKey);
          const kept = dragged([placeHardwareFromEdge('rivet')], { x: dx, y: dy }, ctrlKey);
          expect(kept.readout?.deltaMm).toEqual(free.readout?.deltaMm);
          expect(kept.readout?.clearance?.verdict).toBe(free.readout?.clearance?.verdict);
          expect(kept.readout?.rays.map((ray) => ray.direction)).toEqual(
            free.readout?.rays.map((ray) => ray.direction),
          );
          kept.readout?.rays.forEach((ray, i) => {
            expect(ray.distanceMm).toBeCloseTo(free.readout!.rays[i]!.distanceMm, 5);
          });
          expect(kept.overlay).toBe(free.overlay);
          expect(centre(kept.store).x).toBeCloseTo(centre(free.store).x, 5);
          expect(centre(kept.store).y).toBeCloseTo(centre(free.store).y, 5);
          expect(kept.store.getState().undoLabel).toEqual({ action: 'move' });
        },
      ),
    );
  });

  it('reads how far it went, and the four gaps from the rim to the outline', () => {
    const { manager } = keyFob();
    carry(manager, { x: 30, y: 13 }, { x: 10, y: 3 }, false);
    const readout = manager.readout();
    const gaps = Object.fromEntries(
      readout?.rays.map((ray) => [ray.direction, ray.distanceMm]) ?? [],
    );

    expect(readout?.deltaMm).toEqual({ x: 10, y: 3 });
    expect(gaps.up).toBeCloseTo(26 - 16 - 2, 9);
    expect(gaps.down).toBeCloseTo(16 - 2, 9);
    // Into the round end, centred at (127, 13), three millimetres off its axis.
    expect(gaps.right).toBeCloseTo(127 + Math.sqrt(13 ** 2 - 3 ** 2) - 40 - 2, 9);
  });

  it('draws each gap with its length, and none the screen has no room to label', () => {
    const { manager } = keyFob();
    // Up to y = 21: 3 mm above the rim, 12 px at 4 px/mm, under the 24 px a label needs.
    carry(manager, { x: 30, y: 13 }, { x: 10, y: 8 }, false);
    const words = manager
      .overlay()
      .items.flatMap((item) => (item.kind === 'overlay-text' ? [item.text] : []));

    expect(words).toContain('19.0 mm');
    expect(words).not.toContain('3.0 mm');
  });

  it('reads a whole piece moved by how far it went alone', () => {
    const { manager } = keyFob();
    manager.pointerDown(pointer({ x: 100, y: 5 }));
    manager.pointerMove(pointer({ x: 110, y: 5 }, { ctrlKey: true }));

    expect(manager.readout()).toEqual({ deltaMm: { x: 10, y: 0 }, rays: [], clearance: null });
  });

  it('says nothing of a move that was refused', () => {
    // The counterpart across the fold is placed by it, and moves only with the rivet.
    const { manager, moved } = keyFob();
    carry(manager, { x: 110, y: 13 }, { x: 5, y: 0 }, false);
    expect(manager.readout()).toBeNull();
    manager.pointerUp(pointer({ x: 117, y: 13 }, { ctrlKey: true }));
    expect(moved).toEqual([]);
  });
  it('says a nudge kept, with the clearance it left', () => {
    const { store, manager, moved } = keyFob({ x: 30, y: 22.5 });
    store.select(['rivet']);
    const key: KeyInput = {
      key: 'ArrowUp',
      code: 'ArrowUp',
      means: new Set(['nudgeUp']),
      shiftKey: false,
      ctrlKey: false,
    };
    manager.key(key);
    manager.keyUp('ArrowUp');

    // The rim at 25.5, half a millimetre under the edge.
    expect(moved).toHaveLength(1);
    expect(moved[0]?.deltaMm).toEqual({ x: 0, y: 1 });
    expect(moved[0]?.clearance?.verdict).toBe('too-close');
    expect(moved[0]?.clearance?.clearanceMm).toBeCloseTo(0.5, 9);
  });
});
