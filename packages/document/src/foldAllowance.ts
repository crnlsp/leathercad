import { EPS_ANGLE, EPS_LENGTH, approxEq, approxZero } from '@leathercad/core';
import {
  asDrawn,
  cornerDistances,
  drawnBeyond,
  evaluate,
  findFeature,
  isOpened,
  lockRefusal,
  openingLine,
  openingMm,
  outlineOpenedAt,
  problem,
  type AppliedFoldAllowance,
  type CutContour,
  type Feature,
  type FeatureId,
  type OpenedOutline,
  type Problem,
  type Project,
  type ResolvedFeature,
} from '@leathercad/domain';
import type { Path } from '@leathercad/geometry';

import { command, type Command } from './document.js';
import { renumberCorners } from './pathPoints.js';

/**
 * A fold's allowance put on the outline that crosses it, taken off, and what
 * becomes of it when its fold is deleted (9.1b, E4).
 *
 * The outline is never redrawn by any of these: the allowance is a parameter
 * beside its source, and evaluation reads how far from the pieces' thickness.
 */

/**
 * Makes the outline of a fold's piece longer by the fold's allowance, one
 * undoable step. Changes nothing where `addFoldAllowanceRefusal` says why.
 */
export function addFoldAllowance(foldId: FeatureId): Command {
  return command({ action: 'add-fold-allowance' }, (document) => {
    const planned = plan(document.project, foldId);
    return 'problem' in planned ? document : { project: planned.project };
  });
}

/** Why a fold's allowance cannot be added, or null: asked before the button is pressed (X1). */
export function addFoldAllowanceRefusal(project: Project, foldId: FeatureId): Problem | null {
  const planned = plan(project, foldId);
  return 'problem' in planned ? planned.problem : null;
}

/** Puts the outline opened at a fold back as it was drawn. */
export function removeFoldAllowance(foldId: FeatureId): Command {
  return command({ action: 'remove-fold-allowance' }, (document) => {
    if (removeFoldAllowanceRefusal(document.project, foldId) !== null) return document;
    const applied = outlineOpenedAt(document.project, foldId);
    if (applied === null) return document;
    return { project: withFeature(document.project, asDrawn(applied.outline)) };
  });
}

/** Why it cannot be taken off, or null: a locked outline changes only by being unlocked (S7). */
export function removeFoldAllowanceRefusal(project: Project, foldId: FeatureId): Problem | null {
  const applied = outlineOpenedAt(project, foldId);
  return applied === null ? null : lockRefusal(project, [applied.outline.id, foldId]);
}

/**
 * The project with the allowance added, or what stops it.
 *
 * Which side moves out makes the same piece either way, so the maker is not
 * asked: the right, or the top for a fold lying level, unless something drawn
 * there would be left behind and nothing drawn on the other side would.
 */
function plan(
  project: Project,
  foldId: FeatureId,
): { readonly project: Project } | { readonly problem: Problem } {
  const found = findFeature(project, foldId);
  if (found === null || found.feature.kind !== 'fold-line') {
    return { problem: problem('FEATURE_MISSING', { featureId: foldId }) };
  }
  const { part, feature: fold } = found;
  const about = { featureId: fold.id, featureName: fold.name };
  const refused = (why: ReasonAlone) => ({
    problem: problem('FOLD_ALLOWANCE_REFUSED', { ...about, why }),
  });
  const refusedFor = (why: ReasonAbout, aboutName: string) => ({
    problem: problem('FOLD_ALLOWANCE_REFUSED', { ...about, why, aboutName }),
  });

  const outline = part.features.find(isOuter);
  if (outline === undefined) return refused('no-outline');
  const locked = lockRefusal(project, [outline.id, fold.id]);
  if (locked !== null) return { problem: locked };
  if (isOpened(outline)) {
    const at = part.features.find((f) => f.id === outline.foldAllowance.foldId);
    return refusedFor('already', at?.name ?? fold.name);
  }
  if (outline.source.kind === 'derived') return refused('outline-not-drawn');
  if (fold.source.kind === 'derived') return refused('fold-not-drawn');
  const allowanceMm = openingMm(project, part, fold.id);
  if (typeof allowanceMm === 'string') return refused(allowanceMm);

  const before = resolvedIn(project);
  const foldPath = before.get(fold.id);
  if (foldPath?.ok !== true) return refused('fold-bent');
  const facing = sidesFrom(foldPath.path);
  if (facing === null) return refused('fold-bent');

  const openedOn = (side: AppliedFoldAllowance['side']): Project =>
    withFeature(project, { ...outline, foldAllowance: { foldId: fold.id, side } });

  // Whether the outline can be parted at all is the same on either side, and
  // is the first thing to say: it is the fold that is in the wrong place.
  const opened = resolvedIn(openedOn(facing[0])).get(outline.id);
  if (opened?.ok === false) {
    return opened.problem.code === 'FOLD_ALLOWANCE_NOT_APPLIED'
      ? refused(opened.problem.facts.why)
      : { problem: opened.problem };
  }

  const own = part.features.flatMap((f) => {
    const entry = before.get(f.id);
    return entry?.ok === true ? [entry] : [];
  });
  const leftBehind = (side: AppliedFoldAllowance['side']) => {
    const at = openingLine(foldPath.path, side);
    return own.find((entry) => at !== null && drawnBeyond(entry, fold.id, at));
  };
  const side = facing.find((each) => leftBehind(each) === undefined);
  if (side === undefined) {
    return refusedFor('drawn-beyond', leftBehind(facing[0])?.feature.name ?? fold.name);
  }

  // Everything that follows the outline has to build from the longer one: an
  // inset can find no way round a corner a slanted edge was parted into.
  const next = openedOn(side);
  for (const entry of resolvedIn(next).values()) {
    if (!entry.ok && before.get(entry.feature.id)?.ok === true) {
      return refusedFor('would-break', entry.feature.name);
    }
  }
  return { project: next };
}

type Refusal = Extract<Problem, { code: 'FOLD_ALLOWANCE_REFUSED' }>['facts'];
type ReasonAbout = Extract<Refusal, { aboutName: string }>['why'];
type ReasonAlone = Exclude<Refusal['why'], ReasonAbout>;

/** The side to try first and the other: the right one, or the top of a level fold. */
function sidesFrom(
  foldPath: Path,
): readonly [AppliedFoldAllowance['side'], AppliedFoldAllowance['side']] | null {
  const right = openingLine(foldPath, 'right')?.towards;
  if (right === undefined) return null;
  const level = approxZero(right.x, EPS_ANGLE);
  return (level ? right.y : right.x) > 0 ? ['right', 'left'] : ['left', 'right'];
}

/** The outlines opened at one of these folds that are not among them. */
export function openedAtAny(
  project: Project,
  ids: ReadonlySet<FeatureId>,
): readonly OpenedOutline[] {
  return project.parts
    .flatMap((part) => part.features)
    .filter(isOpened)
    .filter((outline) => ids.has(outline.foldAllowance.foldId) && !ids.has(outline.id));
}

/**
 * The project with an opened outline kept as it is now, as drawn geometry that
 * follows no fold (ADR 0009), or null when it cannot be: it does not build, or
 * something is attached to a corner the opening took away.
 *
 * Its fold is drawn where it is shown, in the middle of what was added, so
 * whatever is folded about it stays put too.
 */
export function withOpeningKept(project: Project, outline: OpenedOutline): Project | null {
  const resolved = resolvedIn(project);
  const entry = resolved.get(outline.id);
  const { foldId } = outline.foldAllowance;
  const fold = resolved.get(foldId);
  if (entry?.ok !== true || fold?.ok !== true || fold.feature.kind !== 'fold-line') return null;

  // Each corner to its number on the drawn path, by where it is and never by
  // which is nearest: a slanted edge parted in two has corners of its own.
  const drawn = cornerDistances(entry.path);
  const corners = entry.anchors.map((at) => {
    const k = at === null ? -1 : drawn.findIndex((d) => approxEq(d, at, EPS_LENGTH));
    return k < 0 ? null : k;
  });
  const kept: CutContour = {
    ...asDrawn(outline),
    source: { kind: 'path', path: entry.path },
    frozenFrom: fold.feature.name,
  };
  const planned = renumberCorners(project, kept, corners);
  if ('problem' in planned) return null;
  return withFeature(planned.project, {
    ...fold.feature,
    source: { kind: 'path', path: fold.path },
  });
}

/** The project with an opened outline back as it was drawn. */
export function withOpeningRemoved(project: Project, outline: OpenedOutline): Project {
  return withFeature(project, asDrawn(outline));
}

function isOuter(feature: Feature): feature is CutContour {
  return feature.kind === 'cut-contour' && feature.role === 'outer';
}

function resolvedIn(project: Project): ReadonlyMap<FeatureId, ResolvedFeature> {
  return new Map(
    evaluate(project)
      .parts.flatMap((part) => part.features)
      .map((entry) => [entry.feature.id, entry] as const),
  );
}

/** `feature` in place of the one with its id, everything else the same object. */
function withFeature(project: Project, feature: Feature): Project {
  return {
    ...project,
    parts: project.parts.map((part) =>
      part.features.some((f) => f.id === feature.id)
        ? { ...part, features: part.features.map((f) => (f.id === feature.id ? feature : f)) }
        : part,
    ),
  };
}
