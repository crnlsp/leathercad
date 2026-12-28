import {
  findFeature,
  isHolesAlongALine,
  withOwnHardware,
  type Derivation,
  type Feature,
  type FeatureId,
  type GeometrySource,
  type Project,
  type ResolvedFeature,
} from '@leathercad/domain';
import type { Path } from '@leathercad/geometry';

import { cornersShown, renumberAttached } from './pathPoints.js';

/** A feature that follows another, and has a drawn form to keep when it no longer can. */
type Freezable = Exclude<Feature, { kind: 'text-label' | 'measurement' }>;

/** `feature` as `path` drew it, following nothing (ADR 0009): what it followed is only named. */
export function frozenAs(
  project: Project,
  feature: Freezable,
  path: Path,
  frozenFrom: string,
): Feature {
  if (feature.source.kind !== 'derived') return feature;
  const source = drawnWhereItIs(feature.source.op, path);
  return { ...withOwnHardware(project, feature), source, frozenFrom } as Feature;
}

/**
 * What a derived feature is drawn as once it follows nothing: its last geometry.
 * A hole placed from an edge is a free hole there (9.24a), a circle with a size
 * to type, as one put on the board is.
 */
export function drawnWhereItIs(op: Derivation, path: Path): GeometrySource {
  const [round] = path.segments;
  return op.type === 'from-edge' && round?.kind === 'arc'
    ? { kind: 'shape', shape: { type: 'circle', centre: round.centre, radius: round.radius } }
    : { kind: 'path', path };
}

/**
 * `project`, where the features of `ids` were just frozen, with everything that
 * names a corner of one naming the same corner still (ADR 0010).
 *
 * A drawn path has the corners it shows. What it was frozen from can have more:
 * a counterpart of a rectangle has four, and a rounding that uses up a side
 * hides the one after it. Nothing here can be refused for that, as a point edit
 * is: the original is going, or the copy is made. So a run or a place that
 * needs a corner the path does not show is frozen where it is too, and is in
 * `frozen`. Neither a dimension nor a seam has a drawn form: the one says its
 * corner is missing (E4), and the other goes, as no file may hold one like it.
 *
 * `was` is each feature as it resolved before any of it.
 */
export function withCornersShown(
  project: Project,
  ids: Iterable<FeatureId>,
  was: (id: FeatureId) => ResolvedFeature | undefined,
): { readonly project: Project; readonly frozen: ReadonlyMap<FeatureId, Feature> } {
  const frozen = new Map<FeatureId, Feature>();
  let next = project;

  const waiting = [...ids];
  for (const id of waiting) {
    const entry = was(id);
    const feature = findFeature(next, id)?.feature;
    if (entry?.ok !== true || feature?.source.kind !== 'path') continue;
    const corners = cornersShown(entry.anchors, feature.source.path);

    // Frozen before anything is renumbered: what follows one of them counts
    // that one's corners from then on, and is seen to in its turn.
    const stranded = new Map<FeatureId, Feature>();
    for (const { owner } of renumberAttached(next, feature, corners).lost) {
      const drawn = was(owner.id);
      if (drawn?.ok !== true || !isFreezable(owner) || owner.source.kind !== 'derived') continue;
      const followed = findFeature(next, owner.source.sourceId)?.feature ?? feature;
      stranded.set(owner.id, frozenAs(project, owner, drawn.path, followed.name));
    }
    for (const [ownerId, owner] of stranded) {
      frozen.set(ownerId, owner);
      waiting.push(ownerId);
    }
    const { project: renumbered, lost } = renumberAttached(
      withFeatures(next, stranded),
      feature,
      corners,
    );
    const unsewn = new Set(lost.flatMap(({ seamId }) => seamId ?? []));
    next =
      unsewn.size === 0
        ? renumbered
        : { ...renumbered, seams: renumbered.seams?.filter((seam) => !unsewn.has(seam.id)) ?? [] };
  }
  return { project: next, frozen };
}

/** Whether a feature has a drawn form: holes along a line have none, nor words, nor a number. */
export function isFreezable(feature: Feature): feature is Freezable {
  return (
    feature.kind !== 'text-label' &&
    feature.kind !== 'measurement' &&
    !isHolesAlongALine(feature.kind)
  );
}

function withFeatures(project: Project, changed: ReadonlyMap<FeatureId, Feature>): Project {
  if (changed.size === 0) return project;
  return {
    ...project,
    parts: project.parts.map((part) =>
      part.features.some((f) => changed.has(f.id))
        ? { ...part, features: part.features.map((f) => changed.get(f.id) ?? f) }
        : part,
    ),
  };
}
