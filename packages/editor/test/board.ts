import {
  DocumentStore,
  addPart,
  emptyDocument,
  rectShape,
  rectanglePart,
  type Command,
} from '@leathercad/document';
import { evaluate, type Project } from '@leathercad/domain';
import { PathOps, type Rect, type Vec2 } from '@leathercad/geometry';

import type { PointerInput, Tool, ToolContext } from '../src/tool.js';
import type { DrawMode } from '../src/tools/commitDrawn.js';
import { Viewport } from '../src/viewport.js';

/**
 * A board for a tool's test: a document, a view of it and what a tool is
 * given. Every test of a tool starts here, and says only the drawing it needs
 * and what of the context matters to it.
 */
export interface Board {
  readonly store: DocumentStore;
  readonly viewport: Viewport;
  readonly ctx: ToolContext;
}

/** An 800 × 600 board at 4 px a millimetre, its origin at the view's own, with `drawing` done. */
export function board(drawing: readonly Command[] = [], context: Partial<ToolContext> = {}): Board {
  const store = new DocumentStore(emptyDocument('proj'));
  for (const command of drawing) store.dispatch(command);
  const viewport = new Viewport();
  viewport.resize(800, 600, 1);
  viewport.scale = 4;
  return {
    store,
    viewport,
    ctx: {
      viewport,
      store,
      dispatch: (command) => store.dispatch(command),
      invalidate: () => {},
      ...context,
    },
  };
}

/** The left button at a point in millimetres, no key held unless `overrides` says so. */
export function pointer(at: Vec2, overrides: Partial<PointerInput> = {}): PointerInput {
  return {
    at,
    atPx: { x: 0, y: 0 },
    button: 0,
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    ...overrides,
  };
}

/** Press, one move through the middle, and release. */
export function drag(
  tool: Tool,
  ctx: ToolContext,
  from: Vec2,
  to: Vec2,
  held: Partial<PointerInput> = {},
): void {
  tool.onPointerDown?.(ctx, pointer(from, held));
  tool.onPointerMove?.(ctx, pointer({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, held));
  tool.onPointerMove?.(ctx, pointer(to, held));
  tool.onPointerUp?.(ctx, pointer(to, held));
}

/** The feature the tool just made: the last one, not the first. */
export function drawnFeature(store: DocumentStore) {
  const features = store.getState().document.project.parts.flatMap((part) => part.features);
  return features[features.length - 1];
}

/**
 * A part for a drawn feature to join.
 *
 * Every mode but *Outline* puts what it draws on the selected part, so these
 * tests need one to exist and be selected. *Outline* makes its own and never
 * reads the selection.
 */
export function withPart(drawAs: DrawMode): Board {
  const made = board([], { drawAs: () => drawAs });
  if (drawAs !== 'outline') {
    const featureId = 'panel-cut';
    made.store.dispatch(
      addPart(
        rectanglePart(
          'panel' as never,
          featureId as never,
          'Panel',
          rectShape({ x: -50, y: -50 }, 200, 200),
        ),
      ),
    );
    made.store.select([featureId as never]);
  }
  return made;
}

/** Press and release on one spot. */
export function click(tool: Tool, ctx: ToolContext, at: Vec2): void {
  tool.onPointerDown?.(ctx, pointer(at));
  tool.onPointerUp?.(ctx, pointer(at));
}

/** The box round what a feature draws. */
export function boxOf(project: Project, id: string): Rect {
  const entry = evaluate(project)
    .parts.flatMap((part) => part.features)
    .find((candidate) => candidate.feature.id === id);
  if (entry?.ok !== true) throw new Error(`${id} did not build`);
  return PathOps.bbox(entry.path)!;
}
