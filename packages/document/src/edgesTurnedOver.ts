import {
  findFeature,
  type Feature,
  type FeatureId,
  type FromEdge,
  type ParametricShape,
  type Project,
} from '@leathercad/domain';
import { MatOps, Vec2Ops, type Mat2x3 } from '@leathercad/geometry';

import { carriesCornersOf } from './pathPoints.js';

/**
 * `after` with each hole placed from an edge of a rectangle that was turned
 * over still at the edge it was at (9.24a).
 *
 * A rectangle turned over is a rectangle again, walked the same way round as
 * before, so its right edge takes the number its left one had, and each edge is
 * walked from its other end. A drawn path keeps its points in the order they
 * were drawn, and needs nothing here. Anything derived from the rectangle
 * carries its corners under its numbers (ADR 0010), and is read the same way.
 */
export function withEdgesTurnedOver(
  before: Project,
  after: Project,
  moves: ReadonlyMap<FeatureId, Mat2x3>,
): Project {
  let project = after;
  for (const { id, source } of before.parts.flatMap((part) => part.features)) {
    const matrix = moves.get(id);
    if (matrix === undefined || !MatOps.isMirrored(matrix)) continue;
    const is = findFeature(after, id)?.feature.source;
    if (source.kind !== 'shape' || source.shape.type !== 'rect') continue;
    if (is?.kind !== 'shape' || is.shape.type !== 'rect') continue;
    const swapped = edgesSwapped(source.shape, matrix, is.shape);
    project = withEdges(project, carriesCornersOf(project, id), swapped);
  }
  return project;
}

type Rectangle = Extract<ParametricShape, { type: 'rect' }>;

/** What each edge of a rectangle is numbered once it is turned over: right for left, or top for bottom. */
function edgesSwapped(was: Rectangle, matrix: Mat2x3, is: Rectangle): readonly number[] {
  const along = (shape: Rectangle) => Vec2Ops.rotate({ x: 1, y: 0 }, shape.rotation);
  return Vec2Ops.dot(MatOps.applyDirection(matrix, along(was)), along(is)) < 0
    ? [2, 1, 0, 3]
    : [0, 3, 2, 1];
}

function withEdges(
  project: Project,
  family: ReadonlySet<FeatureId>,
  swapped: readonly number[],
): Project {
  return {
    ...project,
    parts: project.parts.map((part) => {
      const features = part.features.map((f): Feature => {
        if (f.kind !== 'hardware-hole' || f.source.kind !== 'derived') return f;
        const { op, sourceId } = f.source;
        if (op.type !== 'from-edge' || !family.has(sourceId)) return f;
        return { ...f, source: { ...f.source, op: turnedOver(op, swapped) } };
      });
      return features.some((f, i) => f !== part.features[i]) ? { ...part, features } : part;
    }),
  };
}

/** The same place, from an edge with a new number that is walked from its other end. */
function turnedOver(op: FromEdge, swapped: readonly number[]): FromEdge {
  const { along } = op;
  return {
    ...op,
    // One the rectangle never had is as missing as it was.
    edge: swapped[op.edge] ?? op.edge,
    along:
      along.from === 'middle'
        ? // Zero has no sign to turn.
          { ...along, offsetMm: 0 - along.offsetMm }
        : { ...along, side: along.side === 'before' ? 'after' : 'before' },
  };
}
