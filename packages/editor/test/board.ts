import { DocumentStore, emptyDocument, type Command } from '@leathercad/document';
import type { Vec2 } from '@leathercad/geometry';

import type { PointerInput, Tool, ToolContext } from '../src/tool.js';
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
