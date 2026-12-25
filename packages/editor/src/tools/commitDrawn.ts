import {
  addAllowancePart,
  addCutOut,
  addDrawnStitchLine,
  addFoldLine,
  addMarkingLine,
  addNewPiece,
  pathPart,
  shapePart,
} from '@leathercad/document';
import {
  evaluate,
  findFeature,
  isOnMaterial,
  materialOf,
  pathForShape,
  problem,
  type FeatureId,
  type GeometrySource,
  type PartId,
  type Problem,
} from '@leathercad/domain';

import { quantise } from '@leathercad/core';
import { PathOps, SegmentOps, Vec2Ops, type Vec2 } from '@leathercad/geometry';

import type { ToolContext } from '../tool.js';

/**
 * What the next drawn thing becomes.
 *
 * **One mode, one result** (X4). A mode never reads the selection to decide
 * *what* to make, only which part to make it on — because a new feature is
 * selected the moment it is drawn, so a mode that decided by selection would
 * quietly change meaning on the next draw. See the reconciliation §3.8.
 *
 * `stitch-allowance` is the sixth, built in 4.9: a new part dimensioned from
 * its opening, with the cut edge derived outward from the stitch line the
 * maker drew. Like *Outline* it makes its own part and never reads the
 * selection.
 */
export type DrawMode = 'outline' | 'stitch-allowance' | 'cut-out' | 'stitch' | 'fold' | 'marking';

/** Geometry a tool can actually produce. A derived source is never drawn. */
export type DrawnSource = Extract<GeometrySource, { kind: 'shape' } | { kind: 'path' }>;

/**
 * The modes whose result has to enclose an area (S6).
 *
 * *Stitch + allowance* joins them because the **outline it derives** has to
 * enclose the part, and an outline grown outward from an open run is an open
 * run (`allowance-needs-closed-line`). Refused at the gesture, so the maker
 * hears it while they are drawing rather than from the loader later.
 */
const ENCLOSING: ReadonlySet<DrawMode> = new Set<DrawMode>([
  'outline',
  'stitch-allowance',
  'cut-out',
]);

/**
 * One tool's commit boundary: the only way drawn geometry reaches the document.
 *
 * It exists to hold an invariant no tool should have to remember — **a refused
 * draw always leaves a reason behind** (X1). A tool that called the commit and
 * dropped the `null` would make its drawing vanish in silence, which is what
 * the arc tool did in Outline mode: three clicks, nothing drawn, nothing said.
 *
 * So the refusal is caught here and held until the next drawing begins, and
 * `notice` is what the status bar reads. Every draw tool owns one of these and
 * there is no other entry point.
 */
export interface DrawCommit {
  /**
   * Files this drawing, or holds the reason it could not be filed.
   *
   * Returns the new feature's id, or **null** when refused — the tool still
   * decides what to do with its own state, which is the difference between
   * "not valid yet" and "your work is gone".
   */
  commit(
    ctx: ToolContext,
    nextId: () => string,
    name: string,
    source: DrawnSource,
  ): FeatureId | null;
  /** A new drawing is starting: the user is answering the last refusal. */
  begin(): void;
  /** The held refusal, else whatever the mode has to say for itself. */
  notice(ctx: ToolContext): Problem | null;
}

export function createDrawCommit(): DrawCommit {
  /** Why the last finished drawing was not kept, until another one starts. */
  let held: Problem | null = null;

  return {
    begin() {
      held = null;
    },

    commit(ctx, nextId, name, source) {
      const drawn = onGrid(source);
      held = drawRefusal(ctx, drawn);
      if (held !== null) return null;
      return fileDrawn(ctx, nextId, name, drawn);
    },

    notice(ctx) {
      return held ?? drawTargetNotice(ctx);
    },
  };
}

/**
 * A drawn shape's place and size on the storage grid, as a typed one is
 * (invariant 8, geometry.md §3.3): the pointer's millimetres are user input
 * too. Without it a drawn corner sits between grid points, and Arrange's Left
 * and Bottom — the one place a shape is placed by typing (QA U9) — move it by
 * whole quanta and land beside the number typed.
 *
 * An arc is left as drawn: it runs through the points clicked, or snapped to,
 * and a centre and radius moved onto the grid would move its ends off them.
 * Nor are a drawn path's points quantised here; no field places them.
 */
function onGrid(source: DrawnSource): DrawnSource {
  if (source.kind !== 'shape') return source;
  const shape = source.shape;
  switch (shape.type) {
    case 'rect':
      return {
        ...source,
        shape: {
          ...shape,
          origin: Vec2Ops.quantiseVec(shape.origin),
          width: quantise(shape.width),
          height: quantise(shape.height),
        },
      };
    case 'arc':
      return source;
    case 'circle':
      return {
        ...source,
        shape: {
          ...shape,
          centre: Vec2Ops.quantiseVec(shape.centre),
          radius: quantise(shape.radius),
        },
      };
  }
}

/**
 * Files freshly drawn geometry where the current mode says it belongs.
 *
 * Private on purpose: reaching the document through `DrawCommit` is what makes
 * "no draw tool discards a refusal in silence" a property of the code rather
 * than a habit.
 */
function fileDrawn(
  ctx: ToolContext,
  nextId: () => string,
  name: string,
  source: DrawnSource,
): FeatureId | null {
  const mode = modeOf(ctx);
  const featureId = nextId() as FeatureId;
  // A new piece is of the maker's leather (9.1a, E1), written in when it is
  // made: evaluation never reads a preference, so a file reads the same on
  // every machine.
  const leatherThicknessMm = ctx.makerDefaults?.().leatherThicknessMm ?? undefined;

  if (mode === 'outline') {
    // A new part, always, and the selection is never consulted: an outline is
    // a new piece of leather.
    const part =
      source.kind === 'shape'
        ? shapePart(nextId() as PartId, featureId, name, source.shape)
        : pathPart(nextId() as PartId, featureId, name, source.path);

    // Numbered by the command, "Panel 2" beside a "Panel" (X35).
    ctx.dispatch(
      addNewPiece(leatherThicknessMm === undefined ? part : { ...part, leatherThicknessMm }),
    );
    ctx.store.select([featureId]);
    return featureId;
  }

  if (mode === 'stitch-allowance') {
    // Also a new part, and also blind to the selection — but dimensioned from
    // the *opening*: what was drawn is the stitch line, and the cut edge is
    // derived outward from it. One command, one undo step.
    const outlineId = nextId() as FeatureId;
    ctx.dispatch(
      addAllowancePart(
        nextId() as PartId,
        featureId,
        outlineId,
        source,
        ctx.makerDefaults?.().stitchMarginMm,
        leatherThicknessMm,
      ),
    );
    // The stitch line is selected, not the edge: it is the thing the maker
    // dimensioned and the thing they will retype.
    ctx.store.select([featureId]);
    return featureId;
  }

  const partId = pieceUnder(ctx, placesOf(source));
  if (partId === null) return null;

  ctx.dispatch(commandFor(mode, partId, featureId, source));
  ctx.store.select([featureId]);
  return featureId;
}

function commandFor(
  mode: Exclude<DrawMode, 'outline' | 'stitch-allowance'>,
  partId: PartId,
  featureId: FeatureId,
  source: DrawnSource,
) {
  switch (mode) {
    case 'cut-out':
      return addCutOut(partId, featureId, source);
    case 'stitch':
      return addDrawnStitchLine(partId, featureId, source);
    case 'fold':
      return addFoldLine(partId, featureId, source);
    case 'marking':
      return addMarkingLine(partId, featureId, source);
  }
}

/**
 * The part a drawn feature would join.
 *
 * In order: the **selected part**, when exactly one part heading is picked in
 * the parts panel; else the one part the selected features share. Null when
 * nothing is selected, or when the selection spans two parts — both refusals
 * rather than guesses, because a fold line silently attached to the wrong
 * panel is invisible until the leather is cut (§3.1).
 */
export function targetPart(ctx: ToolContext): PartId | null {
  const { document, selection } = ctx.store.getState();

  if (selection.parts.size > 0) {
    if (selection.parts.size > 1) return null;
    const [only] = selection.parts;
    // A part picked before it was deleted is not a target.
    return document.project.parts.some((part) => part.id === only) ? only! : null;
  }

  const parts = new Set<PartId>();
  for (const id of selection.features) {
    const found = findFeature(document.project, id);
    if (found !== null) parts.add(found.part.id);
  }

  return parts.size === 1 ? [...parts][0]! : null;
}

/**
 * The part something placed at these points joins: `targetPart`, unless none of
 * it is on that piece's leather and all of it is on exactly one other's.
 *
 * What is drawn stays selected, so the piece last drawn is still the target
 * when the maker goes back to the one before it. A rivet clicked in the middle
 * of a pouch's front then joined its back: the front was cut without its hole,
 * and the back's sheet carried a stray circle. Null exactly when `targetPart`
 * is, so what a tool says before the click is still true at it.
 */
export function pieceUnder(ctx: ToolContext, at: readonly Vec2[]): PartId | null {
  const chosen = targetPart(ctx);
  if (chosen === null) return null;
  const pieces = evaluate(ctx.store.getState().document.project).parts.map((piece) => ({
    id: piece.part.id,
    material: materialOf(piece),
  }));
  const own = pieces.find(({ id }) => id === chosen);
  // A piece with no outline yet has no leather to be off.
  if (own === undefined || own.material.outer === null) return chosen;
  if (at.some((point) => isOnMaterial(own.material, point))) return chosen;
  const under = pieces.filter(({ material }) => at.every((point) => isOnMaterial(material, point)));
  return under.length === 1 ? under[0]!.id : chosen;
}

/** Where a drawn source lies, for telling whose leather it is on: its points and its sides' middles. */
function placesOf(source: DrawnSource): readonly Vec2[] {
  const path = source.kind === 'path' ? source.path : pathForShape(source.shape);
  return [
    ...PathOps.vertices(path),
    ...path.segments.map((segment) => SegmentOps.pointAt(segment, 0.5)),
  ];
}

/**
 * Why this drawing would be refused, or null.
 *
 * The check the commit makes, asked first, so a tool can say why instead of
 * appearing to do nothing (X1).
 */
export function drawRefusal(ctx: ToolContext, source: DrawnSource): Problem | null {
  const mode = modeOf(ctx);

  // S6: an outline and a cut-out are both cut, so both have to enclose
  // something. An open path used to be filed silently as a marking line.
  if (ENCLOSING.has(mode) && !enclosesArea(source)) {
    return problem('CONTOUR_NOT_CLOSED', {
      drawing: mode === 'stitch-allowance' ? 'seam' : mode === 'cut-out' ? 'cut-out' : 'outline',
      role: mode === 'cut-out' ? 'inner' : 'outer',
      // A run of points can be closed with another click; an arc cannot, ever,
      // so it must not be told to try.
      closable: source.kind === 'path',
    });
  }

  return drawTargetNotice(ctx);
}

/** Why nothing would happen for want of a part, for the status bar. */
export function drawTargetNotice(ctx: ToolContext): Problem | null {
  const mode = modeOf(ctx);
  // These make their own part and never read the selection.
  if (mode === 'outline' || mode === 'stitch-allowance') return null;
  if (targetPart(ctx) !== null) return null;

  const what = mode === 'cut-out' ? 'cut-out' : 'line';
  const { selection } = ctx.store.getState();
  const spansParts = selection.features.size > 0 || selection.parts.size > 0;
  return spansParts ? problem('TARGET_SPANS_PARTS', { what }) : problem('NO_TARGET_PART', { what });
}

/** Whether drawn geometry encloses an area, by what it is rather than by area. */
function enclosesArea(source: DrawnSource): boolean {
  return source.kind === 'path' ? source.path.closed : source.shape.type !== 'arc';
}

function modeOf(ctx: ToolContext): DrawMode {
  return ctx.drawAs?.() ?? 'outline';
}
