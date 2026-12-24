import {
  EPS_LENGTH,
  EPS_POINT,
  QUANTUM_MM,
  approxEq,
  approxLte,
  approxZero,
  type Mm,
} from '@leathercad/core';
import {
  MatOps,
  PathOps,
  Vec2Ops,
  openAcross,
  reachAcross,
  type OpeningLine,
  type Path,
  type Vec2,
} from '@leathercad/geometry';

import type {
  AppliedFoldAllowance,
  CutContour,
  Feature,
  FeatureId,
  Part,
  Project,
} from './feature.js';
import { foldAllowance } from './foldAllowance.js';
import type { FoldAllowanceObstacle } from './problems/index.js';

/**
 * A fold's allowance applied to an outline (9.1b, E4): the drawn outline split
 * at the fold, one side moved out by the allowance, and the gap closed by a
 * straight strip as wide as it.
 *
 * The crease goes **in the middle of the strip**, half the allowance from where
 * the fold was drawn. The strip is the leather that runs round the bend, so its
 * two ends are where each half lies flat against the other piece: the stitching
 * there is half the allowance further from the crease than the inner piece's,
 * on each side, and pairs with it hole for hole. It is also what puts a
 * counterpart mirrored about the fold on the half that moved, without the
 * allowance being counted twice.
 */
export interface OpenedAtFold {
  readonly allowanceMm: Mm;
  readonly path: Path;
  /** The outline's anchors on `path`; null where the outline was parted on one. */
  readonly anchors: readonly (Mm | null)[];
  /** The fold, in the middle of the strip. */
  readonly foldPath: Path;
  /** The fold as drawn, facing the side that moved. */
  readonly at: OpeningLine;
}

/** An outline as it is drawn: its path, and its anchors along it. */
export interface DrawnOutline {
  readonly path: Path;
  readonly anchors: readonly (Mm | null)[];
}

/** Opens a drawn outline at a drawn fold, or says what stops it. */
export function openAtFold(
  outline: DrawnOutline,
  foldPath: Path,
  side: AppliedFoldAllowance['side'],
  allowanceMm: Mm,
): OpenedAtFold | FoldAllowanceObstacle {
  const at = openingLine(foldPath, side);
  if (at === null) return 'fold-bent';
  const opened = openAcross(outline.path, at, allowanceMm);
  if (!opened.ok) return opened.error;

  const { path, partedAt } = opened.value;
  const lengthMm = PathOps.length(outline.path);
  const half = Vec2Ops.scale(at.towards, allowanceMm / 2);
  return {
    allowanceMm,
    path,
    // A corner on the fold is now at both ends of the strip, so neither end is
    // the corner a run or a dimension meant: missing by name (ADR 0010).
    anchors: outline.anchors.map((s) => {
      if (s === null) return null;
      // A corner where the path starts is kept as its end (`cornerDistances`).
      const isEnd = approxEq(s, lengthMm, EPS_LENGTH);
      const onFold = partedAt.some(
        (parted) => approxEq(parted, s, EPS_LENGTH) || (isEnd && approxZero(parted, EPS_LENGTH)),
      );
      return onFold ? null : s + allowanceMm * partedAt.filter((parted) => parted < s).length;
    }),
    foldPath: PathOps.transform(foldPath, MatOps.fromTranslation(half)),
    at,
  };
}

/** The line a fold lies on, facing one of its sides; null when it is not straight. */
export function openingLine(
  foldPath: Path,
  side: AppliedFoldAllowance['side'],
): OpeningLine | null {
  const straight = straightLineOf(foldPath);
  if (straight === null) return null;
  const left = Vec2Ops.perp(straight.direction);
  return {
    through: straight.origin,
    towards: side === 'left' ? left : Vec2Ops.negate(left),
  };
}

/**
 * The line a path lies on, or `null` when it does not lie on one. `direction`
 * is a unit vector, the way the path starts out.
 *
 * Straight means every segment is a line and all of them are collinear — a
 * fold drawn as two clicks, or as several along the same crease. A curve, or a
 * bend, has no single line and is refused.
 */
export function straightLineOf(path: Path): { origin: Vec2; direction: Vec2 } | null {
  const lines = path.segments.filter((segment) => segment.kind === 'line');
  if (lines.length === 0 || lines.length !== path.segments.length) return null;

  const first = lines[0]!;
  const direction = { x: first.b.x - first.a.x, y: first.b.y - first.a.y };
  const span = Math.hypot(direction.x, direction.y);
  if (approxZero(span, EPS_LENGTH)) return null;

  const unit = { x: direction.x / span, y: direction.y / span };
  for (const segment of lines) {
    for (const point of [segment.a, segment.b]) {
      // Distance from the first segment's line: the cross product of the unit
      // direction with the offset from a point known to be on it.
      const across = unit.x * (point.y - first.a.y) - unit.y * (point.x - first.a.x);
      if (!approxZero(across, EPS_POINT)) return null;
    }
  }

  return { origin: first.a, direction: unit };
}

/** How much an outline is opened by its fold's allowance, or what it is missing. */
export function openingMm(
  project: Project,
  part: Part,
  foldId: FeatureId,
): Mm | FoldAllowanceObstacle {
  const reading = foldAllowance(project, foldId);
  // Not a fold at all is refused before a project is evaluated (S2, S4).
  if (reading === null) return 'not-said';
  if (reading.kind !== 'reading') return reading.kind;
  // The allowance is the outer's to have. A fold can be turned round to say
  // this piece is the inner after its outline was opened.
  return reading.outer.id === part.id ? reading.allowanceMm : 'inner-layer';
}

/** An outline that is opened at a fold: itself, narrowed to say so. */
export type OpenedOutline = CutContour & { readonly foldAllowance: AppliedFoldAllowance };

export function isOpened(feature: Feature): feature is OpenedOutline {
  return feature.kind === 'cut-contour' && feature.foldAllowance !== undefined;
}

/** The outline a fold's allowance is applied to, and its part; null when it is not. */
export function outlineOpenedAt(
  project: Project,
  foldId: FeatureId,
): { readonly part: Part; readonly outline: OpenedOutline } | null {
  for (const part of project.parts) {
    for (const feature of part.features) {
      if (isOpened(feature) && feature.foldAllowance.foldId === foldId) {
        return { part, outline: feature };
      }
    }
  }
  return null;
}

/** An outline as the maker drew it: without its fold's allowance. */
export function asDrawn(outline: CutContour): CutContour {
  const { foldAllowance: _, ...drawn } = outline;
  return drawn;
}

/**
 * The project as it was drawn: every outline without its fold's allowance.
 * What an edit works on, since it is the drawing an edit changes.
 */
export function projectAsDrawn(project: Project): Project {
  if (!project.parts.some((part) => part.features.some(isOpened))) return project;
  return {
    ...project,
    parts: project.parts.map((part) =>
      part.features.some(isOpened)
        ? { ...part, features: part.features.map((f) => (isOpened(f) ? asDrawn(f) : f)) }
        : part,
    ),
  };
}

/**
 * Whether a feature was drawn past a fold, on the side `at` faces, and so
 * stays behind when that side of the outline moves (DR9).
 *
 * What follows the outline moves with it, and so does what is mirrored about
 * the fold itself; what follows something drawn is judged by that. A dimension
 * reads the drawing wherever it is, and where words sit cuts nothing.
 */
export function drawnBeyond(entry: ResolvedDrawing, foldId: FeatureId, at: OpeningLine): boolean {
  const { feature, path } = entry;
  // The outline is what opens, whether or not it has yet.
  if (feature.id === foldId || (feature.kind === 'cut-contour' && feature.role === 'outer')) {
    return false;
  }
  const { source } = feature;
  const drawn =
    source.kind === 'path' ||
    source.kind === 'shape' ||
    (source.kind === 'derived' &&
      source.op.type === 'mirror' &&
      !(source.op.axis.kind === 'fold' && source.op.axis.foldId === foldId));
  if (!drawn) return false;
  const reach = reachAcross(path, at);
  return reach !== null && !approxLte(reach.most, 0, QUANTUM_MM);
}

/** A feature and where it is on the board. */
export interface ResolvedDrawing {
  readonly feature: Feature;
  readonly path: Path;
}
