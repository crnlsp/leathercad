import { QUANTUM_MM, approxZero, quantise } from '@leathercad/core';
import {
  cornerDistances,
  cornersThroughEdit,
  evaluate,
  findFeature,
  fitsIn,
  isOpened,
  lockRefusal,
  outlineOpenedAt,
  problem,
  type Feature,
  type FeatureId,
  type MeasureRef,
  type Problem,
  type Project,
  type SeamAnchor,
  type SeamSide,
} from '@leathercad/domain';
import {
  PathOps,
  Vec2Ops,
  insertPathVertex,
  movePathVertex,
  removePathVertex,
  roundPathVertex,
  sharpenPathArc,
  type Path,
  type PathEdit,
  type Vec2,
} from '@leathercad/geometry';

import type { Command, HistoryLabel } from './document.js';

/**
 * One change to one point of a drawn path (3.9b).
 *
 * Points are numbered as `PathOps.vertices` numbers them: point `i` is where
 * segment `i` starts. A new point goes `t` of the way along a segment, where
 * the outline already runs, so adding one changes nothing a maker can see
 * until it is moved.
 */
export type PathPointEdit =
  | {
      readonly kind: 'move';
      readonly featureId: FeatureId;
      readonly vertex: number;
      readonly to: Vec2;
    }
  | {
      readonly kind: 'insert';
      readonly featureId: FeatureId;
      readonly segment: number;
      readonly t: number;
    }
  | { readonly kind: 'remove'; readonly featureId: FeatureId; readonly vertex: number }
  /** The corner at a point, rounded to a radius (3.9d). */
  | {
      readonly kind: 'round';
      readonly featureId: FeatureId;
      readonly vertex: number;
      readonly radiusMm: number;
    }
  /** A rounded corner — its arc, by segment — sharpened back to a point (3.9d). */
  | { readonly kind: 'sharpen'; readonly featureId: FeatureId; readonly segment: number };

/**
 * Why this point edit cannot be made, or `null`.
 *
 * Pure, and shared with the interface, so a refused drag and the reason shown
 * beside it come from one check (ADR 0013).
 */
export function pathPointRefusal(project: Project, edit: PathPointEdit): Problem | null {
  const planned = plan(project, edit);
  return 'problem' in planned ? planned.problem : null;
}

/**
 * Why this feature's points cannot be edited at all, or `null` when they can.
 *
 * Asked before any particular edit — it is what the Edit Points tool says
 * while a shape or a locked outline is selected (3.9c) — and it is the first
 * question every edit asks, so the two cannot disagree.
 */
export function pointEditingRefusal(project: Project, featureId: FeatureId): Problem | null {
  const found = findFeature(project, featureId);
  if (found === null) return problem('FEATURE_MISSING', { featureId });

  const locked = lockRefusal(project, [featureId]);
  if (locked !== null) return locked;

  const { feature } = found;
  if (feature.kind === 'text-label' || feature.source.kind !== 'path') {
    return problem('NOT_A_DRAWN_PATH', { featureId: feature.id, featureName: feature.name });
  }
  const about = { featureId: feature.id, featureName: feature.name };
  if (isFittedElsewhere(project, feature)) return problem('GUSSET_FITTED', about);
  return isShownElsewhere(project, feature) ? problem('FOLD_ALLOWANCE_APPLIED', about) : null;
}

/** The same of a gusset's outline that its seam makes longer or shorter (9.1c). */
function isFittedElsewhere(project: Project, feature: Feature): boolean {
  if (!fitsIn(project).has(feature.id)) return false;
  return evaluate(project).parts.some((part) =>
    part.features.some(
      (entry) =>
        entry.feature === feature &&
        entry.ok &&
        entry.fitted !== undefined &&
        !approxZero(entry.fitted.changeMm, QUANTUM_MM),
    ),
  );
}

/**
 * Whether a fold's allowance shows this outline or fold where it was not drawn
 * (9.1b), so that a point pressed on the board is not the point stored. One
 * whose allowance could not be applied is shown as drawn, and its points are
 * how to put that right.
 */
function isShownElsewhere(project: Project, feature: Feature): boolean {
  const outline = isOpened(feature)
    ? feature
    : feature.kind === 'fold-line'
      ? outlineOpenedAt(project, feature.id)?.outline
      : undefined;
  if (outline === undefined) return false;
  return evaluate(project).parts.some((part) =>
    part.features.some((entry) => entry.feature === outline && entry.ok),
  );
}

/**
 * Moves, adds or removes a point of a drawn path, in one undoable step.
 *
 * Everything attached to the path's corners — a stitch run between two of
 * them, a dimension to one, and the same on anything derived from the path,
 * which carries its corners under the path's own numbers — is renumbered in
 * the same step, so it stays on the corner it was on (ADR 0010, amended). An
 * edit that would take such a corner away is refused rather than letting the
 * attachment slide to a neighbour.
 */
export function editPathPoint(edit: PathPointEdit): Command {
  const label = LABELS[edit.kind];
  return {
    label,
    apply: (document) => {
      const planned = plan(document.project, edit);
      return 'problem' in planned ? document : { ...document, project: planned.project };
    },
  };
}

const LABELS: { readonly [K in PathPointEdit['kind']]: HistoryLabel } = {
  move: { action: 'move-point' },
  insert: { action: 'add-point' },
  remove: { action: 'remove-point' },
  round: { action: 'round-corner' },
  sharpen: { action: 'sharpen-corner' },
};

type Plan = { readonly project: Project } | { readonly problem: Problem };

function plan(project: Project, edit: PathPointEdit): Plan {
  const refused = pointEditingRefusal(project, edit.featureId);
  if (refused !== null) return { problem: refused };

  const { feature } = findFeature(project, edit.featureId)!;
  const about = { featureId: feature.id, featureName: feature.name };
  // Narrowed again for the compiler; `pointEditingRefusal` has already said so.
  if (feature.kind === 'text-label' || feature.source.kind !== 'path') {
    return { problem: problem('NOT_A_DRAWN_PATH', about) };
  }

  const before = feature.source.path;
  if (edit.kind === 'move') {
    // Moved to where it is: the project as it was, which earns no undo step.
    const at = PathOps.vertices(before)[edit.vertex];
    const to = Vec2Ops.quantiseVec(edit.to);
    if (at !== undefined && Vec2Ops.equals(at, to)) return { project };
  }
  const edited = applyEdit(before, edit);
  if (edited === null) {
    // Said as what was asked: a rounding that does not fit is not a path with
    // too few points, and sharpening a sharp corner is neither.
    if (edit.kind === 'round') {
      return {
        problem: problem('ROUNDING_DOES_NOT_FIT', { ...about, radiusMm: quantise(edit.radiusMm) }),
      };
    }
    if (edit.kind === 'sharpen') return { problem: problem('NOT_A_ROUNDED_CORNER', about) };
    return { problem: problem('POINT_EDIT_DEGENERATE', about) };
  }

  const corners = cornersThroughEdit(before, edited);
  // A drawn path stays one, with its new points; its kind and everything
  // else about it are unchanged.
  const drawn = { ...feature, source: { kind: 'path', path: edited.path } } as Feature;
  return renumberCorners(project, drawn, corners);
}

/**
 * `feature` put in place of the feature with its id, and everything attached
 * to its corners renumbered in the same step: `corners[k]` is the new index of
 * what was corner `k`, or `null` when the change takes that corner away.
 *
 * An attachment is a stitch run between two corners, a dimension to one or a
 * hole placed from the edge between two (9.24a), on the feature or on anything
 * derived from it, which carries its corners under its own numbers (ADR 0010,
 * amended). The first attachment that would lose its corner — or its edge, to a
 * corner new in the middle of it — refuses the whole change, rather than
 * letting it slide to a neighbour.
 */
export function renumberCorners(
  project: Project,
  feature: Feature,
  corners: readonly (number | null)[],
): Plan {
  const about = { featureId: feature.id, featureName: feature.name };
  const family = carriesCornersOf(project, feature.id);

  // Every attachment, renumbered — or the first one that would lose its
  // corner, which refuses the whole edit.
  // A holder rather than a `let`: it is set inside the callbacks below, which
  // the compiler's narrowing does not follow.
  const lost: { owner: { readonly name: string } | null; edgeOf: Feature | null } = {
    owner: null,
    edgeOf: null,
  };
  // How many corners it has now; no change that numbers them leaves a shape.
  const count = feature.source.kind === 'path' ? cornerDistances(feature.source.path).length : 0;
  // A number past the corners is already missing (E4), and stays so: kept as it
  // is, it would name whatever corner the edit happened to create there.
  const missing = (k: number): number => Math.max(k, count);
  const renumber = (k: number, owner: { readonly name: string }): number => {
    if (k < 0) return k;
    if (k >= corners.length) return missing(k);
    const next = corners[k] ?? null;
    if (next === null) {
      lost.owner ??= owner;
      return k;
    }
    return next;
  };
  const renumberEdge = (edge: number, owner: Feature): number => {
    if (edge < 0 || edge >= corners.length) return renumber(edge, owner);
    const from = renumber(edge, owner);
    const to = renumber((edge + 1) % corners.length, owner);
    // The corners at its ends, with another now between them: two edges.
    if (lost.owner === null && to !== (from + 1) % count) lost.edgeOf ??= owner;
    return from;
  };
  // An extent is the box the outline fills, which no corner change detaches.
  const renumberRef = (ref: MeasureRef, owner: Feature): MeasureRef => {
    if (ref.kind !== 'anchor' || !family.has(ref.featureId)) return ref;
    const anchor = renumber(ref.anchor, owner);
    return anchor === ref.anchor ? ref : { ...ref, anchor };
  };

  const parts = project.parts.map((part) => {
    const features = part.features.map((f): Feature => {
      if (f.id === feature.id) return feature;
      if (f.kind === 'text-label') return f;

      const source = f.source;
      if (source.kind === 'measurement') {
        const a = renumberRef(source.a, f);
        const b = renumberRef(source.b, f);
        // Unchanged stays the same object: evaluation caches by identity.
        if (a === source.a && b === source.b) return f;
        return { ...f, source: { ...source, a, b } } as Feature;
      }
      if (
        source.kind === 'derived' &&
        (source.op.type === 'offset' || source.op.type === 'skive-band') &&
        source.op.run.kind === 'between' &&
        family.has(source.sourceId)
      ) {
        const run = source.op.run;
        const fromAnchor = renumber(run.fromAnchor, f);
        const toAnchor = renumber(run.toAnchor, f);
        if (fromAnchor === run.fromAnchor && toAnchor === run.toAnchor) return f;
        return {
          ...f,
          source: {
            ...source,
            op: {
              ...source.op,
              run: { ...run, fromAnchor, toAnchor },
            },
          },
        } as Feature;
      }
      if (
        source.kind === 'derived' &&
        source.op.type === 'from-edge' &&
        family.has(source.sourceId)
      ) {
        const edge = renumberEdge(source.op.edge, f);
        if (edge === source.op.edge) return f;
        return { ...f, source: { ...source, op: { ...source.op, edge } } } as Feature;
      }
      return f;
    });
    return features.every((f, i) => f === part.features[i]) ? part : { ...part, features };
  });

  const renumberSide = (side: SeamSide): SeamSide => {
    if (!family.has(side.holeSetId)) return side;
    const owner = findFeature(project, side.holeSetId)?.feature ?? feature;
    const renumberAnchor = (anchor: SeamAnchor): SeamAnchor =>
      typeof anchor === 'number' ? renumber(anchor, owner) : anchor;
    const stretch = side.stretch;
    if (stretch.kind === 'whole') return side;
    if (stretch.kind === 'from') {
      const anchor = renumberAnchor(stretch.anchor);
      return anchor === stretch.anchor ? side : { ...side, stretch: { ...stretch, anchor } };
    }
    const fromAnchor = renumberAnchor(stretch.fromAnchor);
    const toAnchor = renumberAnchor(stretch.toAnchor);
    return fromAnchor === stretch.fromAnchor && toAnchor === stretch.toAnchor
      ? side
      : { ...side, stretch: { ...stretch, fromAnchor, toAnchor } };
  };
  const seams = project.seams?.map((seam) => {
    const a = renumberSide(seam.a);
    const b = renumberSide(seam.b);
    return a === seam.a && b === seam.b ? seam : { ...seam, a, b };
  });

  if (lost.owner !== null) {
    return { problem: problem('CORNER_IN_USE', { ...about, usedByName: lost.owner.name }) };
  }
  if (lost.edgeOf !== null) {
    return { problem: problem('EDGE_IN_USE', { ...about, usedByName: lost.edgeOf.name }) };
  }
  return {
    project: {
      ...project,
      parts,
      ...(seams === undefined || seams.every((seam, i) => seam === project.seams?.[i])
        ? {}
        : { seams }),
    },
  };
}

function applyEdit(path: Path, edit: PathPointEdit): PathEdit | null {
  switch (edit.kind) {
    case 'move':
      // Typed or dragged, a point is user input, stored to the storage quantum
      // (invariant 8) so the file keeps what the maker set.
      return movePathVertex(path, edit.vertex, {
        x: quantise(edit.to.x),
        y: quantise(edit.to.y),
      });
    case 'insert':
      return insertPathVertex(path, edit.segment, edit.t);
    case 'remove':
      return removePathVertex(path, edit.vertex);
    case 'round':
      // Typed, so stored to the quantum like every other typed length.
      return roundPathVertex(path, edit.vertex, quantise(edit.radiusMm));
    case 'sharpen':
      return sharpenPathArc(path, edit.segment);
  }
}

/**
 * The drawn path and everything derived from it, however indirectly.
 *
 * Each of these carries the path's corners under the path's own numbers — an
 * offset maps them, a mirror reflects them, a hole set exposes its line's — so
 * an attachment to any of them names a corner of the path (ADR 0010, 3).
 */
export function carriesCornersOf(project: Project, rootId: FeatureId): ReadonlySet<FeatureId> {
  const family = new Set<FeatureId>([rootId]);
  const features = project.parts.flatMap((part) => part.features);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of features) {
      if (
        !family.has(f.id) &&
        f.kind !== 'text-label' &&
        f.source.kind === 'derived' &&
        family.has(f.source.sourceId)
      ) {
        family.add(f.id);
        grew = true;
      }
    }
  }
  return family;
}
