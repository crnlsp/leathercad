import {
  addPart,
  DocumentStore,
  emptyDocument,
  rectanglePart,
  rectShape,
} from '@leathercad/document';
import { findFeature } from '@leathercad/domain';
import { PathOps, vec } from '@leathercad/geometry';
import { describe, expect, it } from 'vitest';

import type { ToolContext } from '../tool.js';
import { Viewport } from '../viewport.js';
import {
  createDrawCommit,
  drawRefusal,
  drawTargetNotice,
  targetPart,
  type DrawCommit,
  type DrawMode,
} from './commitDrawn.js';
import { createHardwareTool } from './hardwareTool.js';
import { createTextTool } from './textTool.js';

let counter = 0;
const nextId = (): string => `id-${(counter += 1)}`;

function harness(
  drawAs: DrawMode = 'outline',
  makerDefaults?: ToolContext['makerDefaults'],
): {
  ctx: ToolContext;
  store: DocumentStore;
  draw: DrawCommit;
} {
  const store = new DocumentStore(emptyDocument('proj'));
  const viewport = new Viewport();
  viewport.resize(800, 600, 1);

  return {
    store,
    draw: createDrawCommit(),
    ctx: {
      viewport,
      store,
      dispatch: (command) => store.dispatch(command),
      invalidate: () => {},
      drawAs: () => drawAs,
      ...(makerDefaults === undefined ? {} : { makerDefaults }),
    },
  };
}

/** A part with one rectangular outline, and the id of that outline. */
function addPanel(store: DocumentStore, partId: string): string {
  const featureId = `${partId}-cut`;
  store.dispatch(
    addPart(
      rectanglePart(partId as never, featureId as never, 'Panel', rectShape(vec(0, 0), 100, 60)),
    ),
  );
  return featureId;
}

const line = { kind: 'shape', shape: rectShape(vec(10, 10), 20, 20) } as const;

describe('the drawing commit boundary', () => {
  it('makes a new part when drawing a cut contour, exactly as before', () => {
    const { ctx, store, draw } = harness('outline');

    draw.commit(ctx, nextId, 'Panel', line);

    const project = store.getState().document.project;
    expect(project.parts).toHaveLength(1);
    expect(project.parts[0]!.features[0]!.kind).toBe('cut-contour');
  });

  it('adds a fold line to the selected part rather than a part of its own', () => {
    const { ctx, store, draw } = harness('fold');
    const cutId = addPanel(store, 'p1');
    store.select([cutId as never]);

    draw.commit(ctx, nextId, 'Fold', line);

    const project = store.getState().document.project;
    // One part, two features. A fold line on a part of its own would be a
    // "part" that can never be cut.
    expect(project.parts).toHaveLength(1);
    expect(project.parts[0]!.features.map((f) => f.kind)).toEqual(['cut-contour', 'fold-line']);
  });

  it('makes a new piece of the maker’s leather, and says no thickness when they have not (9.1a)', () => {
    for (const mode of ['outline', 'stitch-allowance'] as const) {
      for (const thickness of [1.4, null]) {
        const { ctx, store, draw } = harness(mode, () => ({
          stitchMarginMm: 3.5,
          leatherThicknessMm: thickness,
        }));
        draw.commit(ctx, nextId, 'Panel', line);
        const [piece] = store.getState().document.project.parts;
        if (thickness === null) expect(piece).not.toHaveProperty('leatherThicknessMm');
        else expect(piece!.leatherThicknessMm).toBe(thickness);
      }
    }
  });

  it('leaves a piece as thick as it is when a fold is drawn on it (9.1a)', () => {
    const { ctx, store, draw } = harness('fold', () => ({
      stitchMarginMm: 3.5,
      leatherThicknessMm: 1.4,
    }));
    store.select([addPanel(store, 'p1') as never]);
    draw.commit(ctx, nextId, 'Fold', line);
    expect(store.getState().document.project.parts[0]).not.toHaveProperty('leatherThicknessMm');
  });

  it('grows Stitch + allowance by the maker’s margin rather than the project’s (U.13)', () => {
    const { ctx, store, draw } = harness('stitch-allowance', () => ({
      stitchMarginMm: 5,
      leatherThicknessMm: null,
    }));
    draw.commit(ctx, nextId, 'Pocket', line);
    const outline = store
      .getState()
      .document.project.parts[0]!.features.find((f) => f.kind === 'cut-contour')!;
    expect(outline.source).toMatchObject({ kind: 'derived', op: { distanceMm: 5 } });
  });

  it('names a fold line for its direction, because the canvas cannot show it', () => {
    const { ctx, store, draw } = harness('fold');
    store.select([addPanel(store, 'p1') as never]);

    draw.commit(ctx, nextId, 'Fold', line);

    expect(store.getState().document.project.parts[0]!.features[1]!.name).toBe('Fold (valley)');
  });

  it('names a marking line for its purpose', () => {
    const { ctx, store, draw } = harness('marking');
    store.select([addPanel(store, 'p1') as never]);

    draw.commit(ctx, nextId, 'Mark', line);

    const feature = store.getState().document.project.parts[0]!.features[1]!;
    expect(feature.kind).toBe('marking-line');
    expect(feature.name).toBe('Alignment');
  });

  it('refuses, changing nothing, when no part is selected', () => {
    const { ctx, store, draw } = harness('fold');
    addPanel(store, 'p1');
    const before = store.getState().document.project;

    expect(draw.commit(ctx, nextId, 'Fold', line)).toBeNull();

    // Identity, not deep equality: immutable updates with structural sharing
    // mean an untouched project is literally the same object, so this proves
    // no command was dispatched rather than that one happened to be a no-op.
    expect(store.getState().document.project).toBe(before);
    expect(drawTargetNotice(ctx)).toEqual({ code: 'NO_TARGET_PART', facts: { what: 'line' } });
  });

  it('refuses when the selection spans two parts, because neither is meant', () => {
    const { ctx, store, draw } = harness('fold');
    const first = addPanel(store, 'p1');
    const second = addPanel(store, 'p2');
    store.select([first as never, second as never]);
    const before = store.getState().document.project;

    expect(draw.commit(ctx, nextId, 'Fold', line)).toBeNull();
    expect(store.getState().document.project).toBe(before);
    expect(drawTargetNotice(ctx)).toEqual({ code: 'TARGET_SPANS_PARTS', facts: { what: 'line' } });
  });

  it('says nothing while drawing cut contours, which need no target', () => {
    const { ctx } = harness('outline');
    expect(drawTargetNotice(ctx)).toBeNull();
  });
});

describe('the drawing modes (§3.8)', () => {
  const closedSquare = {
    kind: 'path',
    path: PathOps.polyline(
      [
        { x: 10, y: 10 },
        { x: 30, y: 10 },
        { x: 30, y: 30 },
        { x: 10, y: 30 },
      ],
      true,
    ),
  } as const;

  const openRun = {
    kind: 'path',
    path: PathOps.polyline(
      [
        { x: 10, y: 10 },
        { x: 30, y: 10 },
      ],
      false,
    ),
  } as const;

  const features = (store: DocumentStore) =>
    store.getState().document.project.parts.flatMap((part) => part.features);

  it('makes a cut-out on the selected part', () => {
    const { ctx, store, draw } = harness('cut-out');
    const panel = addPanel(store, 'p1');
    store.select([panel as never]);

    draw.commit(ctx, nextId, 'Slot', closedSquare);

    expect(features(store).map((f) => [f.kind, f.kind === 'cut-contour' ? f.role : null])).toEqual([
      ['cut-contour', 'outer'],
      ['cut-contour', 'inner'],
    ]);
    // On the part, not in a new one: a hole belongs to the piece it is cut in.
    expect(store.getState().document.project.parts).toHaveLength(1);
  });

  it('refuses a cut-out that encloses nothing, and says why (S6)', () => {
    const { ctx, store, draw } = harness('cut-out');
    const panel = addPanel(store, 'p1');
    store.select([panel as never]);
    const before = store.getState().document;

    expect(draw.commit(ctx, nextId, 'Slot', openRun)).toBeNull();
    expect(store.getState().document).toBe(before);
    expect(drawRefusal(ctx, openRun)).toMatchObject({
      code: 'CONTOUR_NOT_CLOSED',
      facts: { role: 'inner' },
    });
  });

  it('refuses an open outline rather than filing it as a marking line', () => {
    // The old behaviour, and the "mode means something else" problem in
    // miniature: an open path drawn as a cut quietly became a marking line.
    const { ctx, store, draw } = harness('outline');
    const before = store.getState().document;

    expect(draw.commit(ctx, nextId, 'Panel', openRun)).toBeNull();
    expect(store.getState().document).toBe(before);
    expect(drawRefusal(ctx, openRun)).toMatchObject({
      code: 'CONTOUR_NOT_CLOSED',
      facts: { role: 'outer' },
    });
  });

  it('never reads the selection in Outline mode', () => {
    // X4: a mode has one fixed result. An outline is a new piece of leather
    // whatever happens to be selected — otherwise the next draw would change
    // meaning, because what you just drew is what is selected.
    const { ctx, store, draw } = harness('outline');
    const panel = addPanel(store, 'p1');
    store.select([panel as never]);

    draw.commit(ctx, nextId, 'Panel', closedSquare);

    expect(store.getState().document.project.parts).toHaveLength(2);
  });

  it('puts a drawn stitch line on the selected part', () => {
    const { ctx, store, draw } = harness('stitch');
    const panel = addPanel(store, 'p1');
    store.select([panel as never]);

    draw.commit(ctx, nextId, 'Seam', openRun);

    expect(features(store).map((f) => f.kind)).toEqual(['cut-contour', 'stitch-line']);
  });

  it('says a cut-out needs a part, naming what it is placing', () => {
    const { ctx } = harness('cut-out');
    expect(drawRefusal(ctx, closedSquare)).toEqual({
      code: 'NO_TARGET_PART',
      facts: { what: 'cut-out' },
    });
  });
});

describe('a refused drawing always leaves a reason (X1)', () => {
  // The invariant the boundary exists for. It used to live in the polyline
  // tool, which meant the arc tool did not have it: an arc drawn in Outline
  // mode vanished with the status bar saying nothing at all.
  const openRun = {
    kind: 'path',
    path: PathOps.polyline(
      [
        { x: 10, y: 10 },
        { x: 30, y: 10 },
      ],
      false,
    ),
  } as const;

  const openArc = {
    kind: 'shape',
    shape: { type: 'arc', centre: vec(20, 20), radius: 10, startAngle: 0, sweepAngle: Math.PI / 2 },
  } as const;

  for (const [mode, role] of [
    ['outline', 'outer'],
    ['cut-out', 'inner'],
  ] as const) {
    it(`holds the reason an open path was refused in ${mode} mode`, () => {
      const { ctx, store, draw } = harness(mode);
      store.select([addPanel(store, 'p1') as never]);

      expect(draw.commit(ctx, nextId, 'Panel', openRun)).toBeNull();
      expect(draw.notice(ctx)).toMatchObject({
        code: 'CONTOUR_NOT_CLOSED',
        facts: { role, closable: true },
      });
    });

    it(`holds the reason an arc was refused in ${mode} mode`, () => {
      const { ctx, store, draw } = harness(mode);
      store.select([addPanel(store, 'p1') as never]);

      expect(draw.commit(ctx, nextId, 'Line', openArc)).toBeNull();
      // Closing an arc is not a correction anyone can make, so it is not
      // offered as one.
      expect(draw.notice(ctx)).toMatchObject({
        code: 'CONTOUR_NOT_CLOSED',
        facts: { role, closable: false },
      });
    });
  }

  it('lets the reason go when the next drawing begins', () => {
    const { ctx, store, draw } = harness('outline');
    expect(draw.commit(ctx, nextId, 'Panel', openRun)).toBeNull();
    expect(draw.notice(ctx)).not.toBeNull();

    draw.begin();

    expect(draw.notice(ctx)).toBeNull();
    expect(store.getState().document.project.parts).toHaveLength(0);
  });

  it('says nothing after a drawing that was kept', () => {
    const { ctx, store, draw } = harness('marking');
    store.select([addPanel(store, 'p1') as never]);

    expect(draw.commit(ctx, nextId, 'Mark', openRun)).not.toBeNull();
    expect(draw.notice(ctx)).toBeNull();
  });
});

describe('the target part, once parts can be selected (§3.1)', () => {
  const closedSquare = {
    kind: 'path',
    path: PathOps.polyline(
      [
        { x: 10, y: 10 },
        { x: 30, y: 10 },
        { x: 30, y: 30 },
        { x: 10, y: 30 },
      ],
      true,
    ),
  } as const;

  it('is the selected part, without needing a feature picked', () => {
    // The point of part selection: reopen a file, click the part heading, draw
    // a cut-out. Before this the only way to name a part was to pick something
    // already inside it.
    const { ctx, store, draw } = harness('cut-out');
    addPanel(store, 'p1');
    store.selectParts(['p1' as never]);

    expect(targetPart(ctx)).toBe('p1');
    expect(draw.commit(ctx, nextId, 'Slot', closedSquare)).not.toBeNull();
  });

  it('still falls back to the part the selected features are in', () => {
    const { ctx, store } = harness('cut-out');
    const cut = addPanel(store, 'p1');
    store.select([cut as never]);

    expect(targetPart(ctx)).toBe('p1');
  });

  it('refuses when two parts are selected, naming what it would have placed', () => {
    const { ctx, store } = harness('cut-out');
    addPanel(store, 'p1');
    addPanel(store, 'p2');
    store.selectParts(['p1' as never, 'p2' as never]);

    expect(targetPart(ctx)).toBeNull();
    expect(drawTargetNotice(ctx)).toEqual({
      code: 'TARGET_SPANS_PARTS',
      facts: { what: 'cut-out' },
    });
  });

  it('is nothing when the selected part has been deleted underneath it', () => {
    const { ctx, store } = harness('cut-out');
    store.selectParts(['gone' as never]);

    expect(targetPart(ctx)).toBeNull();
  });
});

describe('a drawn shape', () => {
  it('is stored on the 1e-4 mm grid, as a typed one is (invariant 8, QA U9)', () => {
    const { ctx, store, draw } = harness();
    draw.commit(ctx, nextId, 'Panel', {
      kind: 'shape',
      shape: rectShape(vec(10.123456789, -7.000033), 40.00004, 30.99996),
    });
    draw.commit(ctx, nextId, 'Disc', {
      kind: 'shape',
      shape: { type: 'circle', centre: vec(1.23456, 2.34567), radius: 5.00007 },
    });
    const shapes = store
      .getState()
      .document.project.parts.flatMap((part) => part.features)
      .map((feature) => (feature.source.kind === 'shape' ? feature.source.shape : null));
    expect(shapes[0]).toMatchObject({ origin: { x: 10.1235, y: -7 }, width: 40, height: 31 });
    expect(shapes[1]).toMatchObject({ centre: { x: 1.2346, y: 2.3457 }, radius: 5.0001 });
  });
});

describe('whose leather it is on (1.8 QA)', () => {
  const panelAt = (store: DocumentStore, id: string, x: number): void =>
    store.dispatch(
      addPart(rectanglePart(id as never, `${id}-cut` as never, id, rectShape(vec(x, 0), 100, 60))),
    );
  /** Two panels side by side, the second drawn last and so still selected. */
  const pouch = (drawAs: DrawMode) => {
    const made = harness(drawAs);
    panelAt(made.store, 'front', 0);
    panelAt(made.store, 'back', 120);
    made.store.select(['back-cut' as never]);
    return made;
  };
  const span = (x: number, to: number) =>
    ({ kind: 'path', path: PathOps.polyline([vec(x, 30), vec(to, 30)]) }) as const;
  const owner = (store: DocumentStore, id: string | null) =>
    findFeature(store.getState().document.project, id as never)?.part.id;

  it('joins the piece it was drawn on, not the one still selected', () => {
    for (const [mode, source] of [
      ['cut-out', { kind: 'shape', shape: rectShape(vec(10, 10), 20, 20) }],
      ['marking', span(10, 90)],
      ['fold', span(0, 100)],
    ] as const) {
      const { ctx, store, draw } = pouch(mode);
      expect(owner(store, draw.commit(ctx, nextId, 'x', source))).toBe('front');
    }
  });

  it('keeps to the selected piece when any of it is there, or it is on no one piece', () => {
    for (const source of [span(130, 200), span(90, 130), span(105, 115), span(90, 110)]) {
      const { ctx, store, draw } = pouch('marking');
      expect(owner(store, draw.commit(ctx, nextId, 'x', source))).toBe('back');
    }
    const { ctx, store, draw } = pouch('marking');
    panelAt(store, 'lining', 0);
    store.select(['back-cut' as never]);
    expect(owner(store, draw.commit(ctx, nextId, 'x', span(10, 90)))).toBe('back');
  });

  it('puts a rivet and a label on the piece that was clicked', () => {
    const at = {
      at: vec(50, 30),
      atPx: { x: 0, y: 0 },
      button: 0,
      shiftKey: false,
      altKey: false,
      ctrlKey: false,
    };
    for (const make of [createHardwareTool, createTextTool]) {
      const { ctx, store } = pouch('outline');
      make(nextId).onPointerDown!(ctx, at);
      const [placed] = store.getState().selection.features;
      expect(owner(store, placed ?? null)).toBe('front');
    }
  });
});
