import { approxEq, quantise } from '@leathercad/core';
import type { DocumentStore } from '@leathercad/document';
import { RectOps, polyline, type Vec2 } from '@leathercad/geometry';
import { CANVAS, pathItem, type DisplayItem } from '@leathercad/render';

import type { KeyInput, PointerInput } from './input.js';
import { stepOf } from './nudge.js';
import type { SnapKind } from './snap.js';
import type { Viewport } from './viewport.js';

/**
 * What Enter is to a tool worked from the keyboard (U.37): a click where the
 * crosshair is, or — for a tool that drags what is there — the press, and
 * Enter again the release, with the arrows the drag between them.
 */
export type CrosshairUse = 'clicks' | 'drags';

/** Where the crosshair stopped, for the app to say (U.37). */
export interface CrosshairStop {
  /** Where a click there lands: snapped, as a pointer's is. */
  readonly at: Vec2;
  /** What it landed on, or null for open board. */
  readonly on: SnapKind | null;
  /** The arrows came up; or Enter put a point down, took hold of something, or found nothing to do. */
  readonly did: 'moved' | 'placed' | 'held' | 'nothing';
}

/** What the crosshair asks of the board it is on: `ToolManager`. */
export interface CrosshairBoard {
  /** The tool's own word for what Enter is to it; undefined for Select. */
  readonly use: () => CrosshairUse | undefined;
  /** The tool has a shape between its clicks. */
  readonly underway: () => boolean;
  /** The tool has a reason to say for doing nothing. */
  readonly refused: () => boolean;
  /** An arc's end is placed and its through-point awaited (Q52). */
  readonly arcPending: () => boolean;
  /** Hands the tool a key as its own, not as a click. True when it did something. */
  readonly toolKey: (event: KeyInput) => boolean;
  /** Hands the tool a pointer event, snapped as the pointer's own are; what it was handed. */
  readonly send: (kind: 'move' | 'down' | 'up', event: PointerInput) => PointerInput;
  /** Where the pointer is on the board, in device pixels; null when it is off it. */
  readonly pointerPx: () => Vec2 | null;
  /** A button of the pointer is down: the gesture is its. */
  readonly pressed: () => boolean;
}

/** As much of a tool's context as the crosshair uses. */
interface CrosshairContext {
  readonly viewport: Viewport;
  readonly store: DocumentStore;
  invalidate(): void;
  readonly crosshairStopped?: (stop: CrosshairStop) => void;
}

interface Out {
  /** Where the arrows have taken it. A snap moves where a click lands, not this. */
  readonly at: Vec2;
  readonly landed: PointerInput;
  /** Where Enter last clicked, until a point is taken back. */
  readonly clicked: Vec2 | null;
  /** The arrows still down, by where they are. */
  readonly held: ReadonlySet<string>;
}

/** What Enter was held with; an arrow's modifiers are its step's, not the tool's. */
type Held = Pick<KeyInput, 'shiftKey' | 'ctrlKey'>;
const NOTHING_HELD: Held = { shiftKey: false, ctrlKey: false };

/** Kept this far inside the board's edges, clear of its rulers, in CSS pixels. */
const EDGE_PX = 48;
/** Nearer an edge than this it is off the board, or under a ruler. A click's snap may cross `EDGE_PX`. */
const HIDDEN_PX = 36;

/**
 * The pointer's stand-in for the arrow keys (U.37): one crosshair for every
 * tool of the rail but Select. The arrows move it by the nudge's steps and
 * Enter clicks it, through the pointer events the tools already take — so what
 * snaps, previews, refuses and is undone for a pointer does for it, and no tool
 * has a way of its own.
 *
 * It comes out at the first arrow, and until then Enter keeps its other roles.
 */
export class Crosshair {
  private out: Out | null = null;
  /** Where it was last, until the pointer is used: it comes out there again. */
  private last: Vec2 | null = null;

  constructor(private readonly board: CrosshairBoard) {}

  /** Where a click would land, while it is out. */
  place(): Vec2 | null {
    return this.out?.landed.at ?? null;
  }

  /** A key down, before the tool hears it. True when it was the crosshair's. */
  keyDown(ctx: CrosshairContext, event: KeyInput): boolean {
    if (this.board.use() === undefined) return false;
    const step = stepOf(event);
    if (step !== null) {
      if (!this.board.pressed()) this.step(ctx, step, event.code);
      return true;
    }
    if (this.out === null) return false;
    // The last point is gone, so Enter there puts it back rather than finishing.
    if (event.means.has('takeBack')) this.out = { ...this.out, clicked: null };
    if (!event.means.has('crosshairClick')) return false;
    // A key held down is one click.
    if (event.repeat !== true) this.enter(ctx, event);
    return true;
  }

  /** The last arrow to come up is where it stopped. */
  keyUp(ctx: CrosshairContext, code: string): void {
    if (this.out === null || !this.out.held.has(code)) return;
    const held = new Set(this.out.held);
    held.delete(code);
    this.out = { ...this.out, held };
    if (held.size === 0) this.say(ctx, 'moved');
  }

  /** The arrows' key-ups will not come: the window lost the keyboard. */
  keysLost(): void {
    if (this.out !== null) this.out = { ...this.out, held: new Set() };
  }

  /** The point before was taken back by a command, not by the tool's own key. */
  tookBack(): void {
    if (this.out !== null) this.out = { ...this.out, clicked: null };
  }

  /** The pointer is in use, and says where from here. */
  yield(ctx: CrosshairContext): void {
    this.putAway(ctx);
    this.last = null;
  }

  /** It goes, letting go of what it held. */
  putAway(ctx: CrosshairContext): void {
    this.release(ctx, NOTHING_HELD);
    this.hide(ctx);
  }

  /**
   * Something else comes: a key that is neither its own nor Escape, the pointer
   * pressed or the focus gone elsewhere in the window. What it held is kept
   * where it is, as a nudge cut short is, and it stays out.
   */
  letGo(ctx: CrosshairContext): void {
    if (this.release(ctx, NOTHING_HELD)) this.say(ctx, 'placed');
  }

  /** Lets go of what it holds; false when it holds nothing. */
  private release(ctx: CrosshairContext, held: Held): boolean {
    if (this.out === null || !this.holding(ctx)) return false;
    this.board.send('up', eventAt(ctx, this.out.at, held));
    this.out = { ...this.out, at: this.out.landed.at };
    ctx.invalidate();
    return true;
  }

  /** Another tool: it stays out for one it works, and goes for Select. */
  toolChanged(ctx: CrosshairContext): void {
    if (this.out === null) return;
    if (this.board.use() === undefined) this.hide(ctx);
    else this.aim(ctx, { ...this.out, clicked: null }, NOTHING_HELD);
  }

  hide(ctx: CrosshairContext): void {
    if (this.out === null) return;
    this.last = this.out.at;
    this.out = null;
    ctx.invalidate();
  }

  overlay(pxPerMm: number): readonly DisplayItem[] {
    return this.out === null ? [] : crosshairMark(this.out.at, pxPerMm);
  }

  private step(ctx: CrosshairContext, tenths: Vec2, code: string): void {
    const from = this.out ?? { at: this.start(ctx), clicked: null, held: new Set<string>() };
    const at = {
      x: quantise(from.at.x + tenths.x / 10),
      y: quantise(from.at.y + tenths.y / 10),
    };
    this.reveal(ctx, at);
    this.aim(ctx, { ...from, at, held: new Set([...from.held, code]) }, NOTHING_HELD);
  }

  /**
   * Where it comes out: where it was, else under the pointer, else in the
   * middle of the board — on a whole millimetre, so whole steps give whole places.
   */
  private start(ctx: CrosshairContext): Vec2 {
    const view = ctx.viewport.visibleBounds();
    if (this.last !== null && RectOps.containsPoint(view, this.last)) return this.last;
    const pointer = this.board.pointerPx();
    const at = pointer === null ? RectOps.centre(view) : ctx.viewport.toWorld(pointer);
    return { x: Math.round(at.x), y: Math.round(at.y) };
  }

  private reveal(ctx: CrosshairContext, at: Vec2): void {
    ctx.viewport.keepInView(RectOps.fromCorners(at, at), EDGE_PX);
  }

  /** Whether the maker can see it: a zoom or a pan may have left it behind. */
  private inSight(ctx: CrosshairContext, { x, y }: Vec2): boolean {
    const view = ctx.viewport.visibleBounds();
    const margin = ctx.viewport.pxToMm(HIDDEN_PX);
    return (
      x >= view.minX + margin &&
      x <= view.maxX - margin &&
      y >= view.minY + margin &&
      y <= view.maxY - margin
    );
  }

  private enter(ctx: CrosshairContext, event: KeyInput): void {
    if (this.out === null) return;
    const { clicked, at } = this.out;
    // Never a click the maker cannot see: that press only brings it into view.
    if (!this.inSight(ctx, at)) {
      this.reveal(ctx, at);
      this.aim(ctx, this.out, NOTHING_HELD);
      this.say(ctx, 'moved');
      return;
    }
    this.aim(ctx, this.out, event);
    const landed = this.out.landed.at;

    if (this.release(ctx, event)) {
      this.say(ctx, 'placed');
      return;
    }
    // Mid-shape, a second click on one point draws nothing: Enter there is the
    // tool's own, which finishes a polyline — but not while an arc waits for
    // its through-point, which that would throw away.
    if (clicked !== null && same(clicked, landed) && this.board.underway()) {
      const finishes = same(clicked, at) && !this.board.arcPending() && this.board.toolKey(event);
      if (!finishes) this.say(ctx, 'nothing');
      return;
    }

    const before = ctx.store.getState();
    this.board.send('down', eventAt(ctx, at, event));
    if (this.board.use() === 'drags') ctx.store.hold();
    if (!this.holding(ctx)) this.board.send('up', eventAt(ctx, at, event));
    // From where it landed, so the next step is measured from the corner it caught.
    this.out = { ...this.out, at: landed, clicked: landed };
    if (this.holding(ctx)) this.say(ctx, 'held');
    else if (this.board.underway()) this.say(ctx, 'placed');
    else {
      // What was made is said as the selection it becomes, and a refusal as itself.
      const after = ctx.store.getState();
      const changed = after.document !== before.document || after.selection !== before.selection;
      if (!changed && !this.board.refused()) this.say(ctx, 'nothing');
    }
  }

  /**
   * A dragging tool has hold of something: its transaction is open, and held.
   * Read off the document, so a drag ended by Undo or a command is over here too.
   */
  private holding(ctx: CrosshairContext): boolean {
    return this.board.use() === 'drags' && ctx.store.held;
  }

  private aim(ctx: CrosshairContext, next: Omit<Out, 'landed'>, held: Held): void {
    const landed = this.board.send('move', eventAt(ctx, next.at, held));
    this.out = { ...next, landed };
    ctx.invalidate();
  }

  private say(ctx: CrosshairContext, did: CrosshairStop['did']): void {
    if (this.out === null) return;
    const { at, snap } = this.out.landed;
    ctx.crosshairStopped?.({ at, on: snap?.kind ?? null, did });
  }
}

const same = (a: Vec2, b: Vec2): boolean => approxEq(a.x, b.x) && approxEq(a.y, b.y);

/** The pointer event a press of the left button at `at` would be. */
function eventAt(ctx: CrosshairContext, at: Vec2, { shiftKey, ctrlKey }: Held): PointerInput {
  return { at, atPx: ctx.viewport.toScreen(at), button: 0, shiftKey, altKey: false, ctrlKey };
}

/**
 * The crosshair as it is drawn: four arms round an open centre, so the point
 * and the glyph of what it caught show through, each on a casing of the ground
 * so it is seen over a line, a piece or the grid. The same size at any zoom.
 */
function crosshairMark(at: Vec2, pxPerMm: number): readonly DisplayItem[] {
  const { colour, casing, armPx, gapPx, widthPx, casingPx } = CANVAS.crosshair;
  const [near, far] = [gapPx / pxPerMm, (gapPx + armPx) / pxPerMm];
  const arms = [
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    { x: -1, y: 0 },
    { x: 0, y: -1 },
  ].map(({ x, y }) =>
    polyline(
      [
        { x: at.x + x * near, y: at.y + y * near },
        { x: at.x + x * far, y: at.y + y * far },
      ],
      false,
    ),
  );
  // Over the role's own dash.
  const solid = { dashPx: [] };
  return [
    ...arms.map((arm) =>
      pathItem('construction', arm, { ...solid, colour: casing, widthPx: widthPx + 2 * casingPx }),
    ),
    ...arms.map((arm) => pathItem('construction', arm, { ...solid, colour, widthPx })),
  ];
}
