import { EPS_ANGLE, QUANTUM_MM, approxZero, quantise } from '@leathercad/core';
import {
  drawnBeyondFit,
  findFeature,
  fitsIn,
  gussetReading,
  gussetSide,
  isFitted,
  lockRefusal,
  problem,
  unfitted,
  type CutContour,
  type FeatureId,
  type FittedSeam,
  type Problem,
  type Project,
  type Seam,
  type SeamGusset,
} from '@leathercad/domain';
import { MatOps, Vec2Ops, type Mat2x3 } from '@leathercad/geometry';

import { command, type Command } from './document.js';
import { isOuter, resolvedIn, withFeature, withOutlineKept } from './outlineKept.js';

/**
 * What a seam says of its gusset, the gusset's outline fitted to it, and what
 * becomes of the fit when the seam it is for goes (9.1c).
 *
 * The outline is never redrawn by any of these. The fit is a parameter of the
 * seam, and evaluation reads how far from the stitching and the leather.
 */

/**
 * Says which side of a seam is a gusset and how it meets the other, or that
 * neither is. Naming the other side takes a fit off with it: it was not that
 * piece's. A new joint keeps it, and the outline follows. Changes nothing where
 * taking the fit off is refused (`removeGussetFitRefusal`).
 */
export function setSeamGusset(
  seamId: string,
  gusset: Pick<SeamGusset, 'side' | 'joint'> | undefined,
): Command {
  return command({ action: 'change-gusset' }, (document) => {
    const seam = seamIn(document.project, seamId);
    if (seam === undefined) return document;
    const { gusset: before, ...rest } = seam;
    if (
      before?.side !== gusset?.side &&
      removeGussetFitRefusal(document.project, seamId) !== null
    ) {
      return document;
    }
    if (gusset === undefined) {
      return before === undefined ? document : { project: withSeam(document.project, rest) };
    }
    if (before?.side === gusset.side && before.joint === gusset.joint) return document;
    const next: SeamGusset = {
      side: gusset.side,
      ...(gusset.joint === undefined ? {} : { joint: gusset.joint }),
      ...(before?.fit !== undefined && before.side === gusset.side ? { fit: before.fit } : {}),
    };
    return { project: withSeam(document.project, { ...rest, gusset: next }) };
  });
}

/**
 * Makes a seam's gusset the length its seam needs, one undoable step. Changes
 * nothing where `fitGussetRefusal` says why.
 */
export function fitGusset(seamId: string): Command {
  return command({ action: 'fit-gusset' }, (document) => {
    const planned = plan(document.project, seamId);
    return 'problem' in planned ? document : { project: planned.project };
  });
}

/** Why a gusset cannot be fitted, or null: asked before the button is pressed (X1). */
export function fitGussetRefusal(project: Project, seamId: string): Problem | null {
  const planned = plan(project, seamId);
  return 'problem' in planned ? planned.problem : null;
}

/** Puts a fitted gusset back as it was drawn. The seam still says how it is joined. */
export function removeGussetFit(seamId: string): Command {
  return command({ action: 'remove-gusset-fit' }, (document) => {
    const seam = seamIn(document.project, seamId);
    if (seam === undefined || !isFitted(seam)) return document;
    if (removeGussetFitRefusal(document.project, seamId) !== null) return document;
    return { project: withSeam(document.project, unfitted(seam)) };
  });
}

/** Why a fit cannot be taken off, or null: a locked outline changes only by being unlocked (S7). */
export function removeGussetFitRefusal(project: Project, seamId: string): Problem | null {
  const fitted = [...fitsIn(project).values()].find(({ seam }) => seam.id === seamId);
  return fitted === undefined ? null : lockRefusal(project, [fitted.outline.id]);
}

/**
 * The project with the gusset fitted, or what stops it.
 *
 * Which end moves makes the same piece either way, so the maker is not asked:
 * the right, or the top of a gusset standing upright, unless something drawn
 * there would be left behind and nothing drawn at the other end would.
 */
function plan(
  project: Project,
  seamId: string,
): { readonly project: Project } | { readonly problem: Problem } {
  const seam = seamIn(project, seamId);
  const reading = seam === undefined ? null : gussetReading(project, seam);
  const pieces = {
    gussetName: reading?.gusset?.name ?? '',
    panelName: reading?.panel?.name ?? '',
  };
  type Refusal = Extract<Problem, { code: 'GUSSET_FIT_REFUSED' }>['facts'];
  type About = Extract<Refusal, { aboutName: string }>['why'];
  const refused = (why: Exclude<Refusal['why'], About>) => ({
    problem: problem('GUSSET_FIT_REFUSED', { ...pieces, why }),
  });
  const refusedFor = (why: About, aboutName: string) => ({
    problem: problem('GUSSET_FIT_REFUSED', { ...pieces, why, aboutName }),
  });

  if (seam?.gusset === undefined || reading === null) return refused('side-missing');
  if (isFitted(seam)) return refused('already');
  // What cannot be measured is said before what cannot be changed.
  if (reading.kind === 'not-read') return refused(reading.why);
  const { gusset } = seam;
  const part = reading.gusset;
  const outline = part.features.find(isOuter);
  if (outline === undefined) return refused('no-outline');
  const locked = lockRefusal(project, [outline.id]);
  if (locked !== null) return { problem: locked };

  const before = resolvedIn(project);
  const find = (id: FeatureId) => {
    const entry = before.get(id);
    return entry?.ok === true ? entry : undefined;
  };
  const fittedAt = (fit: 'start' | 'end') => {
    const next = withSeam(project, { ...seam, gusset: { ...gusset, fit } });
    const entries = resolvedIn(next);
    return { next, entries, outline: entries.get(outline.id) };
  };

  // Whether it can be fitted at all is the same at either end.
  const toEnd = fittedAt('end');
  if (toEnd.outline?.ok !== true || toEnd.outline.fitted === undefined) {
    const found = toEnd.outline?.ok === false ? toEnd.outline.problem : undefined;
    if (found === undefined) return refused('no-outline');
    return found.code === 'GUSSET_NOT_FITTED' ? refused(found.facts.why) : { problem: found };
  }
  const toStart = fittedAt('start');
  const { towards } = toEnd.outline.fitted.at;
  const upright = approxZero(towards.x, EPS_ANGLE);
  const endIsRight = (upright ? towards.y : towards.x) > 0;
  const ends = endIsRight ? [toEnd, toStart] : [toStart, toEnd];

  const leftBehind = (at: typeof toEnd): string | undefined => {
    const fitted = at.outline?.ok === true ? at.outline.fitted : undefined;
    if (fitted === undefined) return outline.name;
    return part.features.find((feature) => {
      const entry = find(feature.id);
      return entry !== undefined && drawnBeyondFit(entry, fitted.at, find);
    })?.name;
  };
  const chosen = ends.find((each) => leftBehind(each) === undefined);
  if (chosen === undefined) {
    return refusedFor('drawn-beyond', leftBehind(ends[0]!) ?? outline.name);
  }

  // Everything that follows the outline has to build from the new one.
  for (const entry of chosen.entries.values()) {
    if (!entry.ok && find(entry.feature.id) !== undefined) {
      return refusedFor('would-break', entry.feature.name);
    }
  }
  // The stitching has to have come with it, or the two sides are still apart.
  const after = gussetReading(chosen.next, seamIn(chosen.next, seamId)!);
  if (after?.kind !== 'reading' || !approxZero(after.differenceMm, QUANTUM_MM)) {
    return refused('stitching-not-following');
  }
  return { project: chosen.next };
}

/**
 * The fitted seams that lose a side when these features go, whose gusset does
 * not go with them: it would be cut as it was drawn again.
 */
export function fitsLosing(
  project: Project,
  ids: ReadonlySet<FeatureId>,
): readonly { readonly seam: FittedSeam; readonly outline: CutContour }[] {
  return [...fitsIn(project).values()].filter(
    ({ seam, outline }) =>
      (ids.has(seam.a.holeSetId) || ids.has(seam.b.holeSetId)) && !ids.has(outline.id),
  );
}

/**
 * The project with a fitted gusset kept as it is now, as a drawing of its own
 * that follows no seam (ADR 0009), or null when it cannot be: it does not
 * build, or something is attached to a corner the fit took away. A rectangle
 * stays one, longer or shorter, so its sizes can still be typed.
 */
export function withFitKept(project: Project, seam: FittedSeam): Project | null {
  const fit = [...fitsIn(project).values()].find((each) => each.seam === seam);
  const entry = fit === undefined ? undefined : resolvedIn(project).get(fit.outline.id);
  if (fit === undefined || entry?.ok !== true || entry.fitted === undefined) return null;
  const { outline } = fit;
  const { changeMm, at } = entry.fitted;
  const drawn = withSeam(project, unfitted(seam));
  if (approxZero(changeMm, QUANTUM_MM)) return drawn;

  const { source } = outline;
  if (source.kind === 'shape' && source.shape.type === 'rect') {
    const { origin, width, height, rotation } = source.shape;
    const across = Vec2Ops.dot(at.towards, Vec2Ops.vec(Math.cos(rotation), Math.sin(rotation)));
    // A band can only be square to one of its two directions.
    const sideways = Math.abs(across) > Math.SQRT1_2;
    const size = {
      width: quantise(width + (sideways ? changeMm : 0)),
      height: quantise(height + (sideways ? 0 : changeMm)),
    };
    const moved = Vec2Ops.scale(at.towards, changeMm / 2);
    const middle = Vec2Ops.add(Vec2Ops.add(origin, Vec2Ops.vec(width / 2, height / 2)), moved);
    const shape = {
      ...source.shape,
      ...size,
      origin: Vec2Ops.quantiseVec(
        Vec2Ops.sub(middle, Vec2Ops.vec(size.width / 2, size.height / 2)),
      ),
    };
    return withFeature(drawn, { ...outline, source: { ...source, shape } });
  }
  return withOutlineKept(drawn, outline, entry, panelNameOf(project, seam) ?? outline.name);
}

/** Every gusset fitted to a seam that `keeps` does not keep, kept as it is now. */
export function withFitsKept(project: Project, keeps: (seam: Seam) => boolean): Project {
  return (project.seams ?? []).reduce(
    (from, seam) => (isFitted(seam) && !keeps(seam) ? (withFitKept(from, seam) ?? from) : from),
    project,
  );
}

/**
 * `after` with each fitted gusset that was turned over still changing at the
 * same end of the leather. A rectangle turned over is walked the same way round
 * as before, so its stretch's end is then at the other end of the piece.
 */
export function withFitsTurnedOver(
  before: Project,
  after: Project,
  moves: ReadonlyMap<FeatureId, Mat2x3>,
): Project {
  const turned = [...fitsIn(before).values()].flatMap(({ outline, seam }) => {
    const matrix = moves.get(outline.id);
    return matrix !== undefined && MatOps.isMirrored(matrix) ? [{ outline, seam, matrix }] : [];
  });
  if (turned.length === 0) return after;
  const [was, is] = [resolvedIn(before), resolvedIn(after)];
  const facing = (entries: typeof was, id: FeatureId) => {
    const entry = entries.get(id);
    return entry?.ok === true ? entry.fitted?.at.towards : undefined;
  };
  return turned.reduce((project, { outline, seam, matrix }) => {
    const [from, to] = [facing(was, outline.id), facing(is, outline.id)];
    if (from === undefined || to === undefined) return project;
    if (Vec2Ops.dot(MatOps.applyDirection(matrix, from), to) > 0) return project;
    const fit = seam.gusset.fit === 'end' ? 'start' : 'end';
    return withSeam(project, { ...seam, gusset: { ...seam.gusset, fit } });
  }, after);
}

function panelNameOf(project: Project, seam: FittedSeam): string | undefined {
  const panel = gussetSide(seam) === seam.a ? seam.b : seam.a;
  return findFeature(project, panel.holeSetId)?.part.name;
}

const seamIn = (project: Project, id: string): Seam | undefined =>
  project.seams?.find((seam) => seam.id === id);

function withSeam(project: Project, seam: Seam): Project {
  return { ...project, seams: (project.seams ?? []).map((s) => (s.id === seam.id ? seam : s)) };
}
