import { EPS_LENGTH, approxEq } from '@leathercad/core';
import {
  cornerDistances,
  type CutContour,
  type Feature,
  type FeatureId,
  type Project,
  type ResolvedFeature,
  evaluate,
} from '@leathercad/domain';

import { renumberCorners } from './pathPoints.js';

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
 *
 * Each corner is matched to its number on the drawn path by where it is and
 * never by which is nearest: a slanted edge parted in two has corners of its
 * own.
 */
export function withOutlineKept(
  project: Project,
  outline: CutContour,
  entry: Extract<ResolvedFeature, { ok: true }>,
  frozenFrom: string,
): Project | null {
  const drawn = cornerDistances(entry.path);
  const corners = entry.anchors.map((at) => {
    const k = at === null ? -1 : drawn.findIndex((d) => approxEq(d, at, EPS_LENGTH));
    return k < 0 ? null : k;
  });
  const kept: CutContour = { ...outline, source: { kind: 'path', path: entry.path }, frozenFrom };
  const planned = renumberCorners(project, kept, corners);
  return 'problem' in planned ? null : planned.project;
}
