import { addPart, rectShape, rectanglePart, type DocumentStore } from '@leathercad/document';
import type { Feature } from '@leathercad/domain';
import { PathOps, RectOps, type Vec2 } from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import type { CrosshairStop } from './crosshair.js';
import { ToolManager, type KeyInput, type Tool, type ToolContext, type ToolKey } from './tool.js';
import { createArcTool } from './tools/arcTool.js';
import { createCircleTool } from './tools/circleTool.js';
import { createEditPointsTool } from './tools/editPointsTool.js';
import { createGuideTool } from './tools/guideTool.js';
import { createHardwareTool } from './tools/hardwareTool.js';
import { createMeasureTool } from './tools/measureTool.js';
import { createLineTool, createPolylineTool } from './tools/polylineTool.js';
import { createRectangleTool } from './tools/rectangleTool.js';
import { createRotateTool } from './tools/rotateTool.js';
import { createScaleTool } from './tools/scaleTool.js';
import { createSelectTool } from './tools/selectTool.js';
import { createTextTool } from './tools/textTool.js';
import type { Viewport } from './viewport.js';
import { board, boxOf, drawnFeature, pointer } from '../test/board.js';

/**
 * U.37: with any tool but Select the arrow keys move a crosshair and Enter
 * clicks it, through the tools' own pointer events. A 100 × 60 panel from
 * (0, 0), on a board whose middle is made (20, 20), where the crosshair comes out.
 */

interface Keys {
  readonly manager: ToolManager;
  readonly store: DocumentStore;
  readonly viewport: Viewport;
  readonly said: CrosshairStop[];
  /** Taps the arrows from where the crosshair is to a point, in whole steps. */
  go(to: Vec2): void;
  enter(held?: Partial<KeyInput>): void;
}

const START = { x: 20, y: 20 };

function keys(tool: string, context: Partial<ToolContext> = {}): Keys {
  const said: CrosshairStop[] = [];
  const { store, viewport, ctx } = board(
    [addPart(rectanglePart('panel', 'cut', 'Panel', rectShape({ x: 0, y: 0 }, 100, 60)))],
    { crosshairStopped: (stop) => said.push(stop), ...context },
  );
  viewport.centreMm = START;
  store.select(['cut']);
  let made = 0;
  const id = () => `made-${String(++made)}`;
  const select = createSelectTool();
  const tools: Tool[] = [
    select,
    createRectangleTool(id),
    createCircleTool(id),
    createArcTool(id),
    createLineTool(id),
    createPolylineTool(id),
    createHardwareTool(id),
    createTextTool(id),
    createMeasureTool(id, () => 'aligned'),
    createGuideTool(id),
    createEditPointsTool(),
    createRotateTool(),
    createScaleTool(),
  ];
  const manager = new ToolManager(ctx, select, tools);
  manager.activate(tool);

  let at = START;
  const go = (to: Vec2): void => {
    const walk = (by: number, more: string, less: string): void => {
      let left = Math.round(Math.abs(by) * 10);
      for (const [tenths, size] of [
        [100, 'Big'],
        [10, ''],
        [1, 'Fine'],
      ] as const) {
        for (; left >= tenths; left -= tenths) tap(manager, `nudge${by > 0 ? more : less}${size}`);
      }
    };
    walk(to.x - at.x, 'Right', 'Left');
    walk(to.y - at.y, 'Up', 'Down');
    at = to;
  };
  const enter = (held: Partial<KeyInput> = {}): void => {
    expect(manager.key({ ...press('Enter', 'crosshairClick'), ...held })).toBe(true);
    // A click takes the crosshair to where it landed.
    at = manager.crosshair() ?? at;
  };
  return { manager, store, viewport, said, go, enter };
}

function press(key: string, ...means: string[]): KeyInput {
  return { key, code: key, means: new Set(means), shiftKey: false, ctrlKey: false };
}

function tap(manager: ToolManager, means: string): void {
  expect(manager.key(press('Arrow', means as ToolKey))).toBe(true);
  manager.keyUp('Arrow');
}

const features = (store: DocumentStore): readonly Feature[] =>
  store.getState().document.project.parts.flatMap((part) => part.features);

describe('the crosshair (U.37)', () => {
  it('comes out at the first arrow, in the middle of the board, and is drawn', () => {
    const { manager } = keys('circle');
    expect(manager.crosshair()).toBeNull();
    const before = manager.overlay().items.length;

    tap(manager, 'nudgeRight');

    expect(manager.crosshair()).toEqual({ x: 21, y: 20 });
    expect(manager.overlay().items.length).toBeGreaterThan(before);
  });

  it('comes out under the pointer when it is on the board, on a whole millimetre', () => {
    const { manager, viewport } = keys('circle');
    const at = { x: 33.4, y: 41.7 };
    manager.pointerMove({ ...pointer(at), atPx: viewport.toScreen(at) });

    tap(manager, 'nudgeUp');

    expect(manager.crosshair()).toEqual({ x: 33, y: 43 });
  });

  it('leaves Enter to its other roles until it is out', () => {
    const { manager, store } = keys('hardware');
    expect(manager.key(press('Enter', 'crosshairClick'))).toBe(false);
    expect(features(store)).toHaveLength(1);
  });

  it('lands any run of steps exactly on their sum', () => {
    const steps = {
      nudgeLeft: [-1, 0],
      nudgeRightBig: [10, 0],
      nudgeUpFine: [0, 0.1],
      nudgeDown: [0, -1],
      nudgeRightFine: [0.1, 0],
    } as const;
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...(Object.keys(steps) as (keyof typeof steps)[])), {
          minLength: 1,
          maxLength: 40,
        }),
        (run) => {
          const { manager, store } = keys('circle');
          store.undo();
          for (const step of run) tap(manager, step);
          const tenths = run.reduce(
            (sum, step) => ({
              x: sum.x + Math.round(steps[step][0] * 10),
              y: sum.y + Math.round(steps[step][1] * 10),
            }),
            { x: START.x * 10, y: START.y * 10 },
          );
          expect(manager.crosshair()?.x).toBeCloseTo(tenths.x / 10, 9);
          expect(manager.crosshair()?.y).toBeCloseTo(tenths.y / 10, 9);
        },
      ),
      { numRuns: 50 },
    );
  });

  it('snaps as the pointer does, and says what it is on', () => {
    const { manager, go, said } = keys('circle');
    go({ x: 1, y: 1 });
    expect(manager.crosshair()).toEqual({ x: 0, y: 0 });
    expect(said.at(-1)).toEqual({ at: { x: 0, y: 0 }, on: 'endpoint', did: 'moved' });
  });

  it('counts its steps from the corner it clicked, not from where it stood', () => {
    const { manager, go, enter } = keys('circle');
    go({ x: 1, y: 1 });
    enter();
    for (let i = 0; i < 2; i++) tap(manager, 'nudgeLeftBig');
    expect(manager.crosshair()).toEqual({ x: -20, y: 0 });
  });

  it('is spoken when the last arrow comes up, once for a held key', () => {
    const { manager, said } = keys('circle');
    for (let i = 0; i < 5; i++) manager.key(press('ArrowRight', 'nudgeRight'));
    expect(said).toEqual([]);
    manager.keyUp('ArrowRight');
    expect(said).toEqual([{ at: { x: 25, y: 20 }, on: null, did: 'moved' }]);
  });

  it('keeps itself in view, moving the board under it', () => {
    const { manager, viewport } = keys('circle');
    for (let i = 0; i < 40; i++) tap(manager, 'nudgeRightBig');
    expect(manager.crosshair()).toEqual({ x: 420, y: 20 });
    expect(RectOps.containsPoint(viewport.visibleBounds(), { x: 420, y: 20 })).toBe(true);
  });

  it('gives way to the pointer, and comes out next where that is', () => {
    const { manager, viewport } = keys('circle');
    tap(manager, 'nudgeRight');
    const at = { x: 50, y: 30 };
    manager.pointerMove({ ...pointer(at), atPx: viewport.toScreen(at) });
    expect(manager.crosshair()).toBeNull();
    tap(manager, 'nudgeRight');
    expect(manager.crosshair()).toEqual({ x: 51, y: 30 });
  });

  it('stays out for the next tool it works, and goes for Select', () => {
    const { manager } = keys('circle');
    tap(manager, 'nudgeRight');
    manager.activate('hardware');
    expect(manager.crosshair()).toEqual({ x: 21, y: 20 });

    expect(manager.key(press('Escape'))).toBe(true);
    expect(manager.activeTool.id).toBe('select');
    expect(manager.crosshair()).toBeNull();

    manager.activate('text');
    tap(manager, 'nudgeRight');
    expect(manager.crosshair()).toEqual({ x: 22, y: 20 });
  });

  it('brings itself into view before it clicks, when a zoom has left it behind', () => {
    const { manager, store, viewport, go, enter, said } = keys('hardware');
    go({ x: 80, y: 40 });
    viewport.zoomToPercent(1600);
    expect(RectOps.containsPoint(viewport.visibleBounds(), { x: 80, y: 40 })).toBe(false);

    enter();
    expect(features(store)).toHaveLength(1);
    expect(RectOps.containsPoint(viewport.visibleBounds(), { x: 80, y: 40 })).toBe(true);
    expect(said.at(-1)).toMatchObject({ at: { x: 80, y: 40 }, did: 'moved' });

    enter();
    expect(manager.crosshair()).toEqual({ x: 80, y: 40 });
    expect(features(store)).toHaveLength(2);
  });

  it('is not moved while the pointer’s button is down', () => {
    const { manager } = keys('circle');
    manager.pointerDown(pointer({ x: 30, y: 30 }));
    tap(manager, 'nudgeRight');
    expect(manager.crosshair()).toBeNull();
  });

  it('clicks once for a held Enter, and never twice on one point mid-shape', () => {
    const { manager, store, go, enter } = keys('circle');
    go({ x: 30, y: 30 });
    enter();
    enter({ repeat: true });
    enter();
    expect(manager.underway()).toBe(true);
    expect(features(store)).toHaveLength(1);
  });

  it('says so when Enter finds nothing to do, and leaves a refusal to say itself', () => {
    const open = keys('rotate');
    open.store.clearSelection();
    open.go({ x: 20, y: 90 });
    open.enter();
    expect(open.said.at(-1)?.did).toBe('nothing');

    const refused = keys('measure');
    refused.go({ x: 20, y: 90 });
    refused.enter();
    expect(refused.manager.notice()?.code).toBe('MEASURE_NEEDS_ANCHOR');
    expect(refused.said.at(-1)?.did).toBe('moved');
  });

  it('is cancelled by Escape mid-shape, and stays where it is', () => {
    const { manager, go, enter } = keys('arc');
    go({ x: 30, y: 30 });
    enter();
    expect(manager.key(press('Escape'))).toBe(true);
    expect(manager.underway()).toBe(false);
    expect(manager.activeTool.id).toBe('arc');
    expect(manager.crosshair()).toEqual({ x: 30, y: 30 });
  });
});

describe('every tool from the keyboard (U.37)', () => {
  it('draws a rectangle between two clicks', () => {
    const { store, go, enter } = keys('rectangle');
    go({ x: 130, y: 20 });
    enter();
    go({ x: 180, y: 50 });
    enter();
    expect(boxOf(store.getState().document.project, drawnFeature(store)!.id)).toEqual({
      minX: 130,
      minY: 20,
      maxX: 180,
      maxY: 50,
    });
  });

  it('squares a rectangle with Shift and Enter, as Shift and a click do', () => {
    const { store, go, enter } = keys('rectangle');
    go({ x: 130, y: 20 });
    enter();
    go({ x: 180, y: 50 });
    enter({ shiftKey: true });
    const box = boxOf(store.getState().document.project, drawnFeature(store)!.id);
    expect(RectOps.height(box)).toBeCloseTo(50, 9);
  });

  it('draws a circle from its centre', () => {
    const { store, go, enter } = keys('circle');
    go({ x: 150, y: 20 });
    enter();
    go({ x: 170, y: 20 });
    enter();
    expect(drawnFeature(store)?.source).toMatchObject({
      shape: { type: 'circle', centre: { x: 150, y: 20 }, radius: 20 },
    });
  });

  it('draws an arc through three clicks', () => {
    const { store, go, enter } = keys('arc', { drawAs: () => 'marking' });
    go({ x: 20, y: 30 });
    enter();
    go({ x: 60, y: 30 });
    enter();
    go({ x: 40, y: 50 });
    enter();
    expect(drawnFeature(store)?.source).toMatchObject({ shape: { type: 'arc', radius: 20 } });
  });

  it('draws a line between two clicks', () => {
    const { store, go, enter } = keys('line', { drawAs: () => 'fold' });
    go({ x: 30, y: 15 });
    enter();
    go({ x: 70, y: 40 });
    enter();
    const made = drawnFeature(store);
    expect(made?.kind).toBe('fold-line');
    expect(boxOf(store.getState().document.project, made!.id)).toEqual({
      minX: 30,
      minY: 15,
      maxX: 70,
      maxY: 40,
    });
  });

  it('closes a polyline on its first point', () => {
    const { manager, store, go, enter } = keys('polyline');
    for (const at of [
      { x: 130, y: 0 },
      { x: 170, y: 0 },
      { x: 170, y: 30 },
      { x: 130, y: 0 },
    ]) {
      go(at);
      enter();
    }
    expect(manager.underway()).toBe(false);
    const source = drawnFeature(store)?.source;
    expect(source?.kind === 'path' && PathOps.vertices(source.path)).toHaveLength(3);
  });

  it('finishes an open polyline with Enter again on its last point', () => {
    const { manager, store, go, enter } = keys('polyline', { drawAs: () => 'marking' });
    go({ x: 30, y: 15 });
    enter();
    go({ x: 60, y: 15 });
    enter();
    go({ x: 60, y: 40 });
    enter();
    expect(manager.underway()).toBe(true);
    enter();
    expect(manager.underway()).toBe(false);
    const source = drawnFeature(store)?.source;
    expect(source?.kind === 'path' && PathOps.vertices(source.path)).toHaveLength(3);
  });

  it('puts a point back where one was taken back, rather than finishing', () => {
    const { manager, go, enter } = keys('polyline', { drawAs: () => 'marking' });
    go({ x: 30, y: 15 });
    enter();
    go({ x: 60, y: 15 });
    enter();
    manager.takeBack();
    enter();
    expect(manager.underway()).toBe(true);
    enter();
    expect(manager.underway()).toBe(false);
  });

  it('keeps a run whose arc still waits for its through-point', () => {
    const { manager, go, enter } = keys('polyline', { drawAs: () => 'marking' });
    go({ x: 30, y: 15 });
    enter();
    manager.key(press('a', 'arc'));
    go({ x: 60, y: 15 });
    enter();
    expect(manager.arcPending()).toBe(true);
    enter();
    expect(manager.underway()).toBe(true);
    expect(manager.arcPending()).toBe(true);
  });

  it('does not finish a polyline when a snap brings it back to the last point', () => {
    const { manager, enter } = keys('polyline', { drawAs: () => 'marking' });
    for (let i = 0; i < 2; i++) tap(manager, 'nudgeLeftBig');
    for (let i = 0; i < 2; i++) tap(manager, 'nudgeDownBig');
    enter();
    tap(manager, 'nudgeRight');
    expect(manager.crosshair()).toEqual({ x: 0, y: 0 });
    enter();
    expect(manager.underway()).toBe(true);
  });

  it('punches a hole, writes a label and leaves a guide with one click each', () => {
    for (const [tool, kind] of [
      ['hardware', 'hardware-hole'],
      ['text', 'text-label'],
    ] as const) {
      const { store, go, enter } = keys(tool);
      go({ x: 40, y: 35 });
      enter();
      expect(drawnFeature(store)?.kind, tool).toBe(kind);
    }
    const { store, go, enter } = keys('guide');
    go({ x: 40, y: 35 });
    enter();
    enter({ shiftKey: true });
    const guides = store.getState().document.project.guides ?? [];
    expect(guides.map((guide) => [guide.origin, guide.angleRad])).toEqual([
      [{ x: 40, y: 35 }, 0],
      [{ x: 40, y: 35 }, Math.PI / 2],
    ]);
  });

  it('punches beside a corner, not on it, with Ctrl and Enter', () => {
    const { store, go, enter } = keys('hardware');
    go({ x: 2, y: 2 });
    enter({ ctrlKey: true });
    expect(drawnFeature(store)?.source).toMatchObject({ shape: { centre: { x: 2, y: 2 } } });
  });

  it('measures between two corners', () => {
    const { store, go, enter } = keys('measure');
    go({ x: 1, y: 1 });
    enter();
    go({ x: 99, y: 1 });
    enter();
    expect(drawnFeature(store)?.kind).toBe('measurement');
  });

  it('takes hold of a corner with Enter, moves it, and lets go with Enter: one step', () => {
    const { manager, store, go, enter, said } = keys('polyline');
    for (const at of [
      { x: 130, y: 0 },
      { x: 170, y: 0 },
      { x: 170, y: 30 },
      { x: 130, y: 0 },
    ]) {
      go(at);
      enter();
    }
    const made = drawnFeature(store)!.id;
    const project = () => store.getState().document.project;
    const before = store.getState().document;
    manager.activate('points');

    go({ x: 170, y: 30 });
    enter();
    expect(said.at(-1)?.did).toBe('held');
    go({ x: 170, y: 50 });
    enter();

    expect(store.inTransaction).toBe(false);
    expect(boxOf(project(), made).maxY).toBeCloseTo(50, 9);
    store.undo();
    expect(store.getState().document).toBe(before);
  });

  it.each(['rotate', 'scale'])(
    'drags with %s from one Enter to the next, and Escape undoes',
    (tool) => {
      const { manager, store, go, enter } = keys(tool);
      const box = () => boxOf(store.getState().document.project, 'cut');
      const before = box();
      go({ x: 80, y: 50 });
      enter();
      go({ x: 90, y: 55 });
      expect(box()).not.toEqual(before);
      expect(manager.key(press('Escape'))).toBe(true);
      expect(box()).toEqual(before);

      enter();
      go({ x: 80, y: 40 });
      enter();
      expect(store.inTransaction).toBe(false);
      expect(box()).not.toEqual(before);
    },
  );

  it('keeps what it holds when the pointer or the Sheets view takes over', () => {
    for (const leave of [
      (manager: ToolManager) => manager.pointerMove(pointer({ x: 0, y: 0 })),
      (manager: ToolManager) => manager.boardLeft(),
    ]) {
      const { manager, store, go, enter } = keys('scale');
      go({ x: 80, y: 50 });
      enter();
      go({ x: 90, y: 55 });
      const held = store.getState().document;
      leave(manager);
      expect(store.inTransaction).toBe(false);
      expect(store.getState().document).toBe(held);
    }
  });

  describe('what is held is kept', () => {
    const scaling = () => {
      const board = keys('scale');
      const before = board.store.getState().document;
      board.go({ x: 80, y: 50 });
      board.enter();
      board.go({ x: 90, y: 55 });
      const shown = board.store.getState().document;
      expect(shown).not.toBe(before);
      return { ...board, before, shown };
    };

    it('to whoever reads the document while it is held: a save, a close, a print', () => {
      const { store, shown, go } = scaling();
      expect(store.committedDocument).toBe(shown);
      go({ x: 100, y: 60 });
      expect(store.committedDocument).toBe(store.getState().document);
    });

    it.each<[string, (manager: ToolManager) => void]>([
      ['a key of the window’s', (manager) => void manager.key(press('s'))],
      ['another tool', (manager) => manager.activate('circle')],
      ['a press or the focus elsewhere', (manager) => manager.letGo()],
      ['the board closed with its tab', (manager) => manager.closed()],
    ])('by %s, as one step', (_, leave) => {
      const { manager, store, before, shown } = scaling();
      leave(manager);
      expect(store.inTransaction).toBe(false);
      expect(store.getState().document).toBe(shown);
      store.undo();
      expect(store.getState().document).toBe(before);
    });

    it('through a modifier alone, which goes with the next arrow or Enter', () => {
      const { manager, store } = scaling();
      manager.key(press('Shift'));
      expect(store.held).toBe(true);
    });

    it('and Undo then takes it back, and Redo brings it again', () => {
      const { manager, store, before, shown } = scaling();
      expect(manager.takeBack()).toBe(false);
      store.undo();
      expect(store.getState().document).toBe(before);
      store.redo();
      expect(store.getState().document).toBe(shown);
    });

    it('and Delete takes the point held, not the outline', () => {
      const { manager, store, go, enter } = keys('polyline');
      for (const at of [
        { x: 130, y: 0 },
        { x: 170, y: 0 },
        { x: 170, y: 30 },
        { x: 130, y: 30 },
        { x: 130, y: 0 },
      ]) {
        go(at);
        enter();
      }
      const corners = () => {
        const source = drawnFeature(store)?.source;
        return source?.kind === 'path' ? PathOps.vertices(source.path) : [];
      };
      manager.activate('points');
      go({ x: 170, y: 30 });
      enter();
      go({ x: 170, y: 40 });
      expect(manager.key(press('Delete', 'delete', 'removePoint'))).toBe(true);
      expect(corners()).toHaveLength(3);
      store.undo();
      expect(corners()).toContainEqual({ x: 170, y: 40 });
      expect(corners()).toHaveLength(4);
    });

    it('but a pointer’s drag is given up when the board closes under it', () => {
      const { manager, store } = keys('scale');
      const before = store.getState().document;
      manager.pointerDown(pointer({ x: 80, y: 50 }));
      manager.pointerMove(pointer({ x: 90, y: 55 }));
      expect(store.committedDocument).toBe(before);
      manager.closed();
      expect(store.getState().document).toBe(before);
      expect(store.inTransaction).toBe(false);
    });
  });

  it('covers every tool but Select', () => {
    const { manager } = keys('select');
    expect(manager.available.filter((tool) => tool.crosshair === undefined)).toEqual([
      manager.activeTool,
    ]);
  });
});
