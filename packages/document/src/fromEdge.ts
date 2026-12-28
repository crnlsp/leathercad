import { EPS_LENGTH, approxEq, asFiled, type Mm } from '@leathercad/core';
import {
  derivationRefusal,
  findFeature,
  lockRefusal,
  measureFromEdge,
  measureOnEdge,
  moveOnEdge,
  nearestEdge,
  placeFromEdge,
  problem,
  punchedBy,
  straightEdges,
  transformShape,
  type AlongFrom,
  type CutEdge,
  type Feature,
  type FeatureId,
  type FromEdge,
  type GeometrySource,
  type HardwareHole,
  type Part,
  type Problem,
  type Project,
  type ResolvedFeature,
  type StraightEdge,
} from '@leathercad/domain';
import { Vec2Ops, type Mat2x3, type Vec2 } from '@leathercad/geometry';

import { command, type Command } from './document.js';
import { drawnWhereItIs } from './frozen.js';
import { isOuter, resolvedIn, withFeature } from './outlineKept.js';

/**
 * Holes kept at their distances from an edge (9.24b, D10): how one is made so,
 * made free again, and what moving it does.
 *
 * **Nothing here moves a hole but a move.** What it is measured from may change
 * — an edge, another outline, nothing at all — and the hole is where it was.
 */

/** A hole for hardware placed from an edge. */
export type HoleFromEdge = HardwareHole & {
  readonly source: Extract<GeometrySource, { kind: 'derived' }> & { readonly op: FromEdge };
};

export function isFromEdge(feature: Feature): feature is HoleFromEdge {
  return (
    feature.kind === 'hardware-hole' &&
    feature.source.kind === 'derived' &&
    feature.source.op.type === 'from-edge'
  );
}

type Planned = { readonly hole: HardwareHole } | { readonly problem: Problem };
type Resolved = ReadonlyMap<FeatureId, ResolvedFeature>;

/**
 * Keeps a hole at the distances it has from the nearest straight edge of its
 * piece on the board, its cut-outs' among them, one undoable step. The hole stays
 * where it is, and all it is but its place. Changes nothing where
 * `placeFromEdgeRefusal` says why, or where it is kept from an edge already.
 */
export function placeHardwareFromEdge(id: FeatureId): Command {
  return placing('place-from-edge', id, fromNearestEdge);
}

/** Why a hole cannot be kept from an edge, or null: asked before it is offered (X1). */
export function placeFromEdgeRefusal(project: Project, id: FeatureId): Problem | null {
  const planned = fromNearestEdge(project, id);
  return 'problem' in planned ? planned.problem : null;
}

/**
 * Makes a hole kept from an edge a hole of its own where it is, one undoable
 * step. Changes nothing where `placeFreelyRefusal` says why, or where it is one.
 */
export function placeHardwareFreely(id: FeatureId): Command {
  return placing('place-freely', id, freely);
}

/** Why a hole cannot be placed freely, or null. */
export function placeFreelyRefusal(project: Project, id: FeatureId): Problem | null {
  const planned = freely(project, id);
  return 'problem' in planned ? planned.problem : null;
}

function placing(
  action: 'place-from-edge' | 'place-freely',
  id: FeatureId,
  plan: (project: Project, id: FeatureId) => Planned,
): Command {
  return command({ action }, (document) => {
    const planned = plan(document.project, id);
    if ('problem' in planned) return document;
    return planned.hole === findFeature(document.project, id)?.feature
      ? document
      : { project: withFeature(document.project, planned.hole) };
  });
}

function fromNearestEdge(project: Project, id: FeatureId): Planned {
  const found = holeToPlace(project, id);
  if ('problem' in found || isFromEdge(found.hole)) return found;
  const { hole, part } = found;

  const resolved = resolvedIn(project);
  const round = roundOf(resolved, hole);
  if ('problem' in round) return round;
  let nearest: { sourceId: FeatureId; contour: CutEdge; edge: number; distanceMm: Mm } | null =
    null;
  // Of those on the board: a hidden one is not there to choose, or to be lit; a
  // locked one is, for it stays where it is. The outline first: of two as near,
  // it is the one a piece always has.
  const cuts = part.features.filter(({ kind, visible }) => kind === 'cut-contour' && visible);
  for (const { id: sourceId } of [...cuts.filter(isOuter), ...cuts.filter((c) => !isOuter(c))]) {
    const contour = cutEdgeOf(resolved, sourceId);
    const edge = contour === null ? null : nearestEdge(contour, round.centre);
    if (contour === null || edge === null) continue;
    if (nearest !== null && edge.distanceMm >= nearest.distanceMm - EPS_LENGTH) continue;
    nearest = { sourceId, contour, ...edge };
  }

  const op =
    nearest === null
      ? null
      : measureFromEdge(nearest.contour, round.centre, round.radiusMm, nearest.edge);
  if (nearest === null || op === null) return { problem: noStraightEdge(hole) };
  // It follows something again: it is not what is left of anything.
  const { frozenFrom: _was, ...kept } = hole;
  const placed: HardwareHole = {
    ...kept,
    source: { kind: 'derived', sourceId: nearest.sourceId, op },
  };
  const refused = derivationRefusal(project, placed);
  return refused === null ? { hole: placed } : { problem: refused };
}

function freely(project: Project, id: FeatureId): Planned {
  const found = holeToPlace(project, id);
  if ('problem' in found || !isFromEdge(found.hole)) return found;
  const { hole } = found;
  const entry = resolvedIn(project).get(id);
  if (entry?.ok !== true) return { problem: entry?.problem ?? noStraightEdge(hole) };
  return { hole: { ...hole, source: drawnWhereItIs(hole.source.op, entry.path) } };
}

/** The hole asked for, and its piece; or why its place is not to be changed. */
function holeToPlace(
  project: Project,
  id: FeatureId,
): { readonly hole: HardwareHole; readonly part: Part } | { readonly problem: Problem } {
  const found = findFeature(project, id);
  if (found === null) return { problem: problem('FEATURE_MISSING', { featureId: id }) };
  const { feature, part } = found;
  const about = { featureId: feature.id, featureName: feature.name };
  if (feature.kind !== 'hardware-hole') {
    const rule = 'place-needs-hardware-hole';
    return { problem: problem('DERIVATION_INCOMPATIBLE', { ...about, rule }) };
  }
  const locked = lockRefusal(project, [id]);
  if (locked !== null) return { problem: locked };
  if (feature.source.kind === 'derived' && feature.source.op.type === 'mirror') {
    const sourceName = findFeature(project, feature.source.sourceId)?.feature.name ?? '';
    return { problem: problem('PLACED_BY_ORIGINAL', { ...about, sourceName }) };
  }
  return { hole: feature, part };
}

/** A hole with the distances a gesture gives it, or why it has none there. */
export type HoleLanded = Planned;

/**
 * A hole kept from an edge, moved: as large as a free one would be and where one
 * would be, from the edge it has, on its outline as it is `after` the gesture.
 * What would make it oval refuses, as for a free one.
 */
export function holeLanded(
  was: Resolved,
  hole: HoleFromEdge,
  matrix: Mat2x3,
  after: () => Resolved,
): HoleLanded {
  const round = roundOf(was, hole);
  if ('problem' in round) return round;
  const { sourceId, op } = hole.source;
  const moved = transformShape(
    { type: 'circle', centre: round.centre, radius: op.radiusMm },
    matrix,
  );
  if (!moved.ok) return { problem: moved.error };
  // Where its outline takes it, at the distances it has: from there it is moved.
  const is = after();
  const carried = roundOf(is, hole);
  if ('problem' in carried) return carried;
  const contour = cutEdgeOf(is, sourceId);
  const now = is.get(hole.id)?.feature;
  if (moved.value.type !== 'circle' || contour === null || now === undefined || !isFromEdge(now)) {
    return { problem: noStraightEdge(hole) };
  }
  const { centre, radius } = moved.value;
  // It has gone with its outline: its distances are the very ones it had.
  if (Vec2Ops.equals(centre, carried.centre) && approxEq(radius, op.radiusMm)) return { hole: now };
  const there = moveOnEdge(contour, now.source.op, Vec2Ops.sub(centre, carried.centre));
  return there === null
    ? { problem: noStraightEdge(hole) }
    : placedBy(hole, sourceId, { ...there, radiusMm: asFiled(radius) });
}

/**
 * A hole kept from an edge made to follow another outline: it stays where it is,
 * from the nearest edge of that one. One with no place to stay at keeps its
 * numbers, to be put right in its fields.
 */
export function followingAnother(
  project: Project,
  hole: HoleFromEdge,
  sourceId: FeatureId,
): Planned {
  const { op } = hole.source;
  if (sourceId === hole.source.sourceId) return { hole };
  const resolved = resolvedIn(project);
  const contour = cutEdgeOf(resolved, sourceId);
  if (contour === null || straightEdges(contour).length === 0) {
    return { problem: noStraightEdge(hole) };
  }
  const round = roundOf(resolved, hole);
  const measured = 'problem' in round ? op : measureFromEdge(contour, round.centre, round.radiusMm);
  return measured === null
    ? { problem: noStraightEdge(hole) }
    : placedBy(hole, sourceId, { ...op, ...measured });
}

/**
 * The edges a hole could be kept from on the outline it follows, and how many
 * corners that has, to number them by; none while it cannot be drawn.
 */
export function edgesToKeepFrom(
  project: Project,
  hole: HoleFromEdge,
): { readonly corners: number; readonly edges: readonly StraightEdge[] } {
  const contour = cutEdgeOf(resolvedIn(project), hole.source.sourceId);
  return contour === null
    ? { corners: 0, edges: [] }
    : { corners: contour.anchors.length, edges: straightEdges(contour) };
}

/**
 * What a hole's distances are from another edge of the outline it follows, or
 * from another part of the one it has: the first of `ways` that edge has, and
 * null where it has none. The hole stays where it is. One that has no place
 * keeps its distances, and is that far from what is chosen.
 */
export function distancesFrom(
  project: Project,
  hole: HoleFromEdge,
  edge: number,
  ways: readonly AlongFrom[],
): FromEdge | null {
  const { sourceId, op } = hole.source;
  const resolved = resolvedIn(project);
  const contour = cutEdgeOf(resolved, sourceId);
  if (contour === null) return null;
  const round = roundOf(resolved, hole);
  for (const way of ways) {
    if ('problem' in round) {
      const there: FromEdge = { ...op, edge, along: alongFrom(op, way) };
      if (typeof placeFromEdge(contour, there) !== 'string') return there;
    } else {
      const there = measureOnEdge(contour, edge, way, round.centre, op.radiusMm);
      if (there !== null) return { ...op, ...there };
    }
  }
  return null;
}

/** What a hole kept from an edge is measured from, along it. */
export const wayAlong = ({ along }: FromEdge): AlongFrom =>
  along.from === 'middle' ? 'middle' : along.side;

/** The same distance along it, where it is measured from there; else in the middle, or as far in. */
function alongFrom(op: FromEdge, way: AlongFrom): FromEdge['along'] {
  if (way === wayAlong(op)) return op.along;
  return way === 'middle'
    ? { from: 'middle', offsetMm: 0 }
    : { from: 'side', side: way, insetMm: op.insetMm };
}

const placedBy = (hole: HoleFromEdge, sourceId: FeatureId, op: FromEdge): Planned => ({
  hole: { ...hole, source: { ...hole.source, sourceId, op } },
});

const noStraightEdge = ({ id, name }: Feature): Problem =>
  problem('NO_STRAIGHT_EDGE', { featureId: id, featureName: name });

/** Where a hole is and how large, or why it is nowhere. */
function roundOf(
  resolved: Resolved,
  hole: HardwareHole,
): { readonly centre: Vec2; readonly radiusMm: Mm } | { readonly problem: Problem } {
  const entry = resolved.get(hole.id);
  if (entry?.ok === false) return { problem: entry.problem };
  const [round] = entry === undefined ? [] : punchedBy(entry);
  return round ?? { problem: noStraightEdge(hole) };
}

/** A cut contour as it resolves: what a hole is measured on. Null for anything else. */
function cutEdgeOf(resolved: Resolved, id: FeatureId): CutEdge | null {
  const entry = resolved.get(id);
  return entry?.ok === true && entry.feature.kind === 'cut-contour'
    ? { path: entry.path, anchors: entry.anchors, role: entry.feature.role }
    : null;
}
