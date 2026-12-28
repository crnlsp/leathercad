import {
  type CutContour,
  type Feature,
  type FeatureId,
  type Project,
  type ResolvedFeature,
  evaluate,
} from '@leathercad/domain';

import { cornersShown, renumberCorners } from './pathPoints.js';

/** Every feature of a project as it resolves, by id. */
export function resolvedIn(project: Project): ReadonlyMap<FeatureId, ResolvedFeature> {
  return new Map(
    evaluate(project)
      .parts.flatMap((part) => part.features)
      .map((entry) => [entry.feature.id, entry] as const),
  );
}

/** `feature` in place of the one with its id, everything else the same object. */
export function withFeature(project: Project, feature: Feature): Project {
  return {
    ...project,
    parts: project.parts.map((part) =>
      part.features.some((f) => f.id === feature.id)
        ? { ...part, features: part.features.map((f) => (f.id === feature.id ? feature : f)) }
        : part,
    ),
  };
}

export function isOuter(feature: Feature): feature is CutContour {
  return feature.kind === 'cut-contour' && feature.role === 'outer';
}

/**
 * The project with `outline` drawn as `entry` resolved it (ADR 0009), and what
 * is attached to its corners renumbered; null when a corner it needs is gone.
 */
export function withOutlineKept(
  project: Project,
  outline: CutContour,
  entry: Extract<ResolvedFeature, { ok: true }>,
  frozenFrom: string,
): Project | null {
  const kept: CutContour = { ...outline, source: { kind: 'path', path: entry.path }, frozenFrom };
  const planned = renumberCorners(project, kept, cornersShown(entry.anchors, entry.path));
  return 'problem' in planned ? null : planned.project;
}
