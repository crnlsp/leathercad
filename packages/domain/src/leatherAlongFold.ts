import { QUANTUM_MM, approxLte, type Mm } from '@leathercad/core';
import { PathOps, SegmentOps, Vec2Ops, intersectPaths, polyline } from '@leathercad/geometry';
import type { Path, Vec2 } from '@leathercad/geometry';

import type { ResolvedFeature } from './evaluate.js';
import { straightLineOf } from './foldOpening.js';
import type { FeatureId, FoldLine } from './feature.js';
import type { Material } from './material.js';

/** The leather a fold goes across, edge to edge. */
export interface LeatherAlongFold {
  readonly widthMm: Mm;
  readonly from: Vec2;
  readonly to: Vec2;
  /** The other folds its crease goes on in, past a slot: what else the width was read from. */
  readonly alsoIn: readonly FeatureId[];
  /**
   * Whether a fold before it on the piece is part of the same crease and goes
   * round the very ring it does. The ring is said and bought there, once.
   */
  readonly isRepeat: boolean;
}

/** Another fold of a piece, which a crease may go on in. */
export interface Crease {
  readonly id: FeatureId;
  readonly path: Path;
  /** Whether it goes round the very ring the fold does, and is before it on the piece. */
  readonly isSameRingBefore: boolean;
}

/**
 * How far two points that were drawn as one may lie apart: each is stored to
 * the quantum, so an edge and a fold drawn along it may be one either side.
 */
export const APART_MM: Mm = 2 * QUANTUM_MM;

/** Whether leather this wide goes through a ring this wide inside. Level, it does. */
export function goesThrough(widthMm: Mm, insideMm: Mm): boolean {
  return approxLte(widthMm, insideMm, APART_MM);
}

/**
 * How wide the leather is where it folds (9.39), or null where that has no
 * answer: a fold that is not straight, a piece with no closed outline, or a
 * fold with no leather either side of it.
 *
 * Read off the material, never off the line drawn, which overshoots the edge or
 * stops short of it. The line is carried on both ways and cut where the
 * material's edges cross it, and what counts is each stretch of leather the
 * drawn fold is on, whole. Leather means on **both** sides: along the
 * piece's own edge, or a tab's shoulder, nothing turns.
 *
 * From the first stretch's edge to the last one's, so a strap with a slot for
 * the buckle's tongue is as wide as the strap: what goes round one ring goes
 * round it together. A fold drawn on one side of the slot is that side's alone,
 * unless one of `others` (`creasesBeside`) goes on with the crease past the
 * slot, as the watch strap's do. Not past the edge of the piece: two arms are
 * folded apart.
 */
export function leatherAlongFold(
  { outer, holes }: Material,
  foldPath: Path,
  others: readonly Crease[] = [],
): LeatherAlongFold | null {
  const fold = straightLineOf(foldPath);
  if (outer === null || !outer.closed || fold === null) return null;
  const { origin, direction } = fold;
  const box = PathOps.bbox(outer);
  if (box === null) return null;

  const alongOf = (point: Vec2): Mm => Vec2Ops.dot(Vec2Ops.sub(point, origin), direction);
  const pointAt = (mm: Mm): Vec2 => Vec2Ops.add(origin, Vec2Ops.scale(direction, mm));
  const reachOf = (points: readonly Vec2[]) => {
    const along = points.map(alongOf);
    return { from: Math.min(...along), to: Math.max(...along) };
  };

  // Past the piece at both ends, so it crosses every edge it is in line with.
  const { minX, minY, maxX, maxY } = box;
  const reach = reachOf([
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
  ]);
  const whole = polyline([pointAt(reach.from - 1), pointAt(reach.to + 1)], false);

  const left = Vec2Ops.perp(direction);
  const isOnFold = (point: Vec2) =>
    Math.abs(Vec2Ops.dot(Vec2Ops.sub(point, origin), left)) <= APART_MM;
  const edges = [outer, ...holes];
  const cuts = [
    ...edges.flatMap((edge) => intersectPaths(whole, edge).map(({ point }) => point)),
    // A side that lies along the fold is not crossed by it, but ends on it: a
    // tab's shoulders part the tab from the piece behind it.
    ...edges.flatMap((edge) => endsOf(edge).filter(isOnFold)),
  ]
    .map(alongOf)
    .sort((a, b) => a - b);

  // An open cut is a slit: it parts the leather, and takes none away.
  const openings = holes.filter((hole) => hole.closed);
  const aside = Vec2Ops.scale(left, APART_MM);
  const stretches = cuts.slice(1).flatMap((to, i) => {
    const from = cuts[i]!;
    if (to - from <= APART_MM) return [];
    const middle = pointAt((from + to) / 2);
    const sides = [Vec2Ops.add(middle, aside), Vec2Ops.sub(middle, aside)];
    const is = !sides.every((side) => PathOps.containsPoint(outer, side))
      ? 'edge'
      : sides.some((side) => openings.some((hole) => PathOps.containsPoint(hole, side)))
        ? 'opening'
        : 'leather';
    return [{ from, to, is } as const];
  });
  type Stretch = (typeof stretches)[number];
  const drawnBy = (path: Path) => {
    const drawn = reachOf(endsOf(path));
    return ({ from, to, is }: Stretch) =>
      is === 'leather' && Math.min(to, drawn.to) - Math.max(from, drawn.from) > APART_MM;
  };

  const isFolded = drawnBy(foldPath);
  const [first, last] = [stretches.findIndex(isFolded), stretches.findLastIndex(isFolded)];
  if (first < 0) return null;

  // On past a slot, while another fold drawn on the same line goes on.
  const inLine = others
    .filter(({ path }) => endsOf(path).every(isOnFold))
    .map((other) => ({ ...other, isFolded: drawnBy(other.path) }));
  const alsoIn = new Set<FeatureId>();
  const carriedOn = (end: number, step: 1 | -1): number => {
    let reached = end;
    for (let i = end + step; i in stretches && stretches[i]!.is !== 'edge'; i += step) {
      const next = stretches[i]!;
      const folds = inLine.filter((other) => other.isFolded(next));
      for (const { id } of folds) alsoIn.add(id);
      if (folds.length > 0) reached = i;
      else if (next.is === 'leather') break;
    }
    return reached;
  };
  const [start, end] = [carriedOn(first, -1), carriedOn(last, 1)];
  const crease = stretches.slice(start, end + 1);
  const [from, to] = [stretches[start]!.from, stretches[end]!.to];
  return {
    widthMm: to - from,
    from: pointAt(from),
    to: pointAt(to),
    alsoIn: [...alsoIn],
    isRepeat: inLine.some((other) => other.isSameRingBefore && crease.some(other.isFolded)),
  };
}

/**
 * The folds of a piece that the crease of one of them may go on in: those that
 * go round nothing, and those that go round the very ring it does, one being
 * mirrored from the other. Two that each say a ring go round two.
 */
export function creasesBeside(
  fold: FoldLine,
  features: readonly ResolvedFeature[],
  originalOf: (fold: FoldLine) => FoldLine,
): readonly Crease[] {
  const original = originalOf(fold);
  let isBefore = true;
  return features.flatMap((entry) => {
    const { feature } = entry;
    if (feature.id === fold.id) isBefore = false;
    if (!entry.ok || feature.kind !== 'fold-line' || feature.id === fold.id) return [];
    const other = originalOf(feature);
    const isSameRing = other.id === original.id;
    if (!isSameRing && other.holds !== undefined) return [];
    return [{ id: feature.id, path: entry.path, isSameRingBefore: isSameRing && isBefore }];
  });
}

/** Where each segment of a path starts and ends. */
const endsOf = (path: Path): readonly Vec2[] =>
  path.segments.flatMap((segment) => [SegmentOps.start(segment), SegmentOps.end(segment)]);
