import {
  EPS_LENGTH,
  EPS_POINT,
  EPS_RATIO,
  QUANTUM_MM,
  approxGte,
  approxLte,
  approxZero,
  type Mm,
} from '@leathercad/core';
import {
  PathOps,
  Vec2Ops,
  closeAcross,
  openAcross,
  reachAcross,
  type OpeningLine,
  type Path,
  type Vec2,
} from '@leathercad/geometry';

import type {
  CutContour,
  Feature,
  FeatureId,
  MirrorAxis,
  Part,
  Project,
  Seam,
  SeamGusset,
  SeamSide,
} from './feature.js';
import { findFeature } from './feature.js';
import {
  anchorsPastOpening,
  drawnBeyond,
  isOpened,
  straightLineOf,
  type DrawnOutline,
} from './foldOpening.js';
import type { FindResolved, Resolved } from './gusset.js';
import type { GussetFitObstacle } from './problems/index.js';

/**
 * A gusset's outline made the length its seam needs (9.1c): the drawn outline
 * opened across its straight part and one end moved out, or a band taken out
 * and that end moved in. As a fold's allowance (`openAtFold`) it is a
 * derivation: what the maker drew is untouched and stands behind it.
 */
export interface FittedOutline {
  readonly path: Path;
  /** The outline's anchors on `path`. */
  readonly anchors: readonly (Mm | null)[];
  /** How much longer it is than it was drawn, below zero when shorter. */
  readonly changeMm: Mm;
  /** Where on the drawing, facing the end that moves: everything past it moved. */
  readonly at: OpeningLine;
}

/** A seam whose gusset is fitted: itself, narrowed to say so. */
export type FittedSeam = Seam & {
  readonly gusset: SeamGusset & { readonly fit: NonNullable<SeamGusset['fit']> };
};

export function isFitted(seam: Seam): seam is FittedSeam {
  return seam.gusset?.fit !== undefined;
}

/** The side of a seam that is its gusset. */
export function gussetSide(seam: Seam & { readonly gusset: SeamGusset }): SeamSide {
  return seam.gusset.side === 'a' ? seam.a : seam.b;
}

/** Every gusset fitted to its seam, by its outline's id. */
export function fitsIn(project: Project): ReadonlyMap<FeatureId, GussetInUse> {
  const found = new Map<FeatureId, GussetInUse>();
  for (const seam of project.seams ?? []) {
    if (!isFitted(seam)) continue;
    const part = findFeature(project, gussetSide(seam).holeSetId)?.part;
    const outline = part?.features.find(isOuterContour);
    if (part === undefined || outline === undefined) continue;
    const known = found.get(outline.id);
    found.set(outline.id, {
      project,
      part,
      outline,
      seam: known?.seam ?? seam,
      again: known !== undefined,
    });
  }
  return found;
}

export interface GussetInUse {
  readonly project: Project;
  readonly part: Part;
  readonly outline: CutContour;
  readonly seam: FittedSeam;
  /** Another seam of the same outline says it is fitted too: only one can be. */
  readonly again: boolean;
}

const isOuterContour = (feature: Feature): feature is CutContour =>
  feature.kind === 'cut-contour' && feature.role === 'outer';

/**
 * What stops an outline from being fitted, before anything is measured: null
 * when nothing does. `fits` is every fitted outline in the project.
 */
export function fitObstacle(
  { project, outline, seam, again }: GussetInUse,
  fits: ReadonlyMap<FeatureId, unknown>,
): GussetFitObstacle | null {
  if (again) return 'already';
  if (isOpened(outline)) return 'opened-at-fold';
  if (outline.source.kind === 'derived') return 'outline-not-drawn';
  const own = gussetSide(seam);
  if (!followedBy(project, own.holeSetId).includes(outline.id)) return 'stitching-not-following';
  // Its length would be read before its own fit, and be out by that much.
  const panel = own === seam.a ? seam.b : seam.a;
  if (followedBy(project, panel.holeSetId).some((id) => id !== outline.id && fits.has(id))) {
    return 'panel-fitted';
  }
  return null;
}

/** Everything a feature follows, itself first. Ends at a loop, which is refused elsewhere. */
export function followedBy(project: Project, id: FeatureId): readonly FeatureId[] {
  const seen: FeatureId[] = [];
  let next: FeatureId | undefined = id;
  while (next !== undefined && !seen.includes(next)) {
    seen.push(next);
    const source: Feature['source'] | undefined = findFeature(project, next)?.feature.source;
    next = source?.kind === 'derived' ? source.sourceId : undefined;
  }
  return seen;
}

/**
 * Fits a drawn outline whose gusset's stretch is `run`, as it is walked, or
 * says what stops it.
 *
 * It changes across the middle of the stretch's longest straight part, square
 * to it, where nothing but two straight edges is met, so no corner, curve or
 * end is reshaped. Where that would be met twice — a stretch that comes back
 * past it — the next longest is tried, because each crossing would change it.
 */
export function fitOutline(
  outline: DrawnOutline,
  run: Path,
  end: NonNullable<SeamGusset['fit']>,
  differenceMm: Mm,
): FittedOutline | GussetFitObstacle {
  let longest: GussetFitObstacle | undefined;
  for (const { middle, along, lengthMm } of straightParts(run)) {
    const towards = Vec2Ops.normalise(end === 'end' ? along : Vec2Ops.negate(along));
    if (approxZero(differenceMm, EPS_LENGTH)) {
      const at = { through: middle, towards };
      return { path: outline.path, anchors: outline.anchors, changeMm: 0, at };
    }
    const bandMm = Math.max(0, -differenceMm);
    // What is taken out is taken out of the middle.
    const at = { through: Vec2Ops.sub(middle, Vec2Ops.scale(towards, bandMm / 2)), towards };
    const fitted =
      approxLte(lengthMm, bandMm, QUANTUM_MM) || crossedAgain(run, at, bandMm)
        ? null
        : differenceMm > 0
          ? openAcross(outline.path, at, differenceMm)
          : closeAcross(outline.path, at, bandMm);
    if (fitted?.ok === true) {
      const { path, partedAt } = fitted.value;
      const anchors =
        differenceMm > 0
          ? anchorsPastOpening(outline, partedAt, differenceMm)
          : // No corner is in the band, so none is lost.
            outline.anchors.map((s) =>
              s === null ? null : s - bandMm * partedAt.filter((parted) => parted < s).length,
            );
      return { path, anchors, changeMm: differenceMm, at };
    }
    // The longest part's reason is the one to give.
    const why = fitted?.error ?? (bandMm > 0 ? 'too-short' : 'no-straight-part');
    longest ??= why === 'not-crossed' ? 'no-straight-part' : why;
  }
  return longest ?? 'no-straight-part';
}

/** A run's straight edges, the longest first. */
function straightParts(run: Path) {
  return run.segments
    .flatMap((segment) => {
      if (segment.kind !== 'line') return [];
      const along = Vec2Ops.sub(segment.b, segment.a);
      const lengthMm = Vec2Ops.len(along);
      if (approxZero(lengthMm, EPS_LENGTH)) return [];
      return [{ middle: Vec2Ops.lerp(segment.a, segment.b, 0.5), along, lengthMm }];
    })
    .map((part) => ({ ...part, quanta: Math.round(part.lengthMm / QUANTUM_MM) }))
    .sort((a, b) => b.quanta - a.quanta);
}

/** Whether more of a run than one edge lies across a line, or in the band past it. */
function crossedAgain(run: Path, at: OpeningLine, bandMm: Mm): boolean {
  const met = run.segments.filter((segment) => {
    const reach = reachAcross(PathOps.open([segment]), at);
    return (
      reach !== null &&
      !approxLte(reach.most, 0, EPS_POINT) &&
      !approxGte(reach.least, bandMm, EPS_POINT)
    );
  });
  return met.length > 1;
}

/**
 * Whether a feature was drawn on the end of a gusset that moves, and so stays
 * behind when it does (DR9): `drawnBeyond`, of a fit.
 *
 * A mirror about a line the way the end moves carries what it mirrors along
 * with it — the stitching of a gusset's second long edge, mirrored about its
 * middle — so it is judged by that.
 */
export function drawnBeyondFit(entry: Resolved, at: OpeningLine, find: FindResolved): boolean {
  const { source } = entry.feature;
  if (source.kind === 'derived' && source.op.type === 'mirror') {
    const direction = axisDirection(source.op.axis, find);
    const mirrored = find(source.sourceId);
    if (
      mirrored !== undefined &&
      direction !== null &&
      approxZero(Vec2Ops.cross(direction, at.towards), EPS_RATIO)
    ) {
      return drawnBeyondFit(mirrored, at, find);
    }
  }
  return drawnBeyond(entry, null, at);
}

function axisDirection(axis: MirrorAxis, find: FindResolved): Vec2 | null {
  if (axis.kind === 'line') return Vec2Ops.vec(Math.cos(axis.angleRad), Math.sin(axis.angleRad));
  const fold = find(axis.foldId);
  return fold === undefined ? null : (straightLineOf(fold.path)?.direction ?? null);
}
