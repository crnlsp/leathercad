import { EPS_LENGTH, type Mm } from '@leathercad/core';
import {
  PathOps,
  Vec2Ops,
  circle,
  intersectPaths,
  polyline,
  type Path,
  type Vec2,
} from '@leathercad/geometry';

import type { ResolvedPart } from './evaluate.js';
import type { PartId } from './feature.js';
import { distanceToEdge, isOnMaterial, materialOf, type Material } from './material.js';

/**
 * Where a piece's grain arrow goes (9.22, E5): a fact, derived on every
 * evaluation and never stored. How long the arrow is drawn, and its heads, are
 * the theme's (`render`), in true millimetres.
 */
export interface GrainMark {
  readonly partId: PartId;
  /** On the leather: the outline's centre of area, unless that is off it, on a fold along the grain or on a punched hole. */
  readonly point: Vec2;
  /** A unit vector along the grain. Either way: a grain has no head. */
  readonly direction: Vec2;
  /** How far the point is from the nearest edge, outline or cut-out: the room an arrow has. */
  readonly roomMm: Mm;
}

/**
 * The grain arrow of a piece whose grain is said, or null: not said, or no
 * outline to put it in.
 *
 * `grainDeg` is in the piece's own frame, which is the board's — so whatever
 * turns the piece turns the arrow, on paper too, where the paths it is drawn
 * as turn with the rest of the piece.
 */
export function grainMark(part: ResolvedPart): GrainMark | null {
  const { grainDeg } = part.part;
  if (grainDeg === undefined) return null;
  const material = materialOf(part);
  if (material.outer === null) return null;
  const centre = PathOps.centreOfArea(material.outer);
  if (centre === null) return null;
  const radians = (grainDeg * Math.PI) / 180;
  const direction = { x: Math.cos(radians), y: Math.sin(radians) };
  const onLeather = isOnMaterial(material, centre)
    ? centre
    : widestSpanMiddle(material, centre, { x: 1, y: 0 }, []);
  if (onLeather === null) return null;
  const folds = foldsAlong(part, onLeather, direction);
  const clearOfFolds =
    folds.length === 0
      ? onLeather
      : (widestSpanMiddle(material, onLeather, Vec2Ops.perp(direction), folds) ?? onLeather);
  const point = clearOfPunches(part, material, clearOfFolds, direction);
  return {
    partId: part.part.id,
    point,
    direction,
    roomMm: distanceToEdge(material, point),
  };
}

/** How near a fold runs, and over how much of the arrow, for the two to print as one line. */
const ALONG_FOLD = { withinMm: 3, reachMm: 10 } as const;

/**
 * The folds an arrow at `point` would be drawn along: a wallet folded down its
 * middle with its grain down the fold, where each line would hide the other. A
 * fold that crosses the arrow leaves both to be read, and is not one.
 */
function foldsAlong(part: ResolvedPart, point: Vec2, direction: Vec2): readonly Path[] {
  const reach = Vec2Ops.scale(direction, ALONG_FOLD.reachMm);
  const either = [Vec2Ops.add(point, reach), Vec2Ops.sub(point, reach)];
  return part.features.flatMap((entry) =>
    entry.ok &&
    entry.feature.kind === 'fold-line' &&
    either.every((at) => PathOps.distanceToPath(entry.path, at) <= ALONG_FOLD.withinMm)
      ? [entry.path]
      : [],
  );
}

/**
 * Half the longest arrow the theme draws (`GRAIN_ARROW.lengthMm`), which this
 * package cannot read. `render`'s `grainArrow.test.ts` holds the two together.
 */
const LONGEST_REACH_MM = 20;

/** Kept between a punched hole's rim and the arrow, whose heads are wider than its line. */
const CLEAR_OF_PUNCH_MM = 2;

/**
 * `point`, or, where an arrow there would run over a punched hole, the middle
 * of the longest stretch along the grain between the edges and the holes. That
 * keeps it beside a fold it was moved off. `point` still where no such stretch
 * holds an arrow. A cut-out needs no say here: the arrow is never longer than
 * its room, which is measured to cut-outs as to the outline.
 */
function clearOfPunches(
  part: ResolvedPart,
  material: Material,
  point: Vec2,
  direction: Vec2,
): Vec2 {
  const punches = punchesAlong(part, point, direction);
  const isClear = (at: Vec2): boolean => {
    const reachMm = Math.min(distanceToEdge(material, at), LONGEST_REACH_MM);
    return punches.every(({ centre, clearMm }) => Vec2Ops.dist(centre, at) > clearMm + reachMm);
  };
  if (isClear(point)) return point;
  const moved = widestSpanMiddle(
    material,
    point,
    direction,
    punches.map(({ centre, clearMm }) => circle(centre, clearMm)),
    (at) => punches.every(({ centre, clearMm }) => Vec2Ops.dist(centre, at) >= clearMm),
  );
  return moved !== null && isClear(moved) ? moved : point;
}

/** A hole the arrow must miss: its centre, and how far from it is clear of its rim. */
interface PunchToClear {
  readonly centre: Vec2;
  readonly clearMm: Mm;
}

/**
 * The holes punched on the arrow's own line: a strap's adjustment holes, down
 * its middle as its grain is, where an arrow would print over the first of
 * them. Hardware holes and rows only; stitching runs near an edge, which the
 * arrow's room already keeps it from.
 */
function punchesAlong(part: ResolvedPart, point: Vec2, direction: Vec2): readonly PunchToClear[] {
  const across = Vec2Ops.perp(direction);
  return part.features
    .flatMap((entry) => {
      if (!entry.ok) return [];
      if (entry.holes?.radiusMm !== undefined) {
        const { holes, radiusMm } = entry.holes;
        return holes.map((hole) => ({ centre: hole.point, radiusMm }));
      }
      const [only] = entry.path.segments;
      return entry.feature.kind === 'hardware-hole' && only?.kind === 'arc'
        ? [{ centre: only.centre, radiusMm: only.radius }]
        : [];
    })
    .map(({ centre, radiusMm }) => ({ centre, clearMm: radiusMm + CLEAR_OF_PUNCH_MM }))
    .filter(
      ({ centre, clearMm }) => Math.abs(Vec2Ops.dot(Vec2Ops.sub(centre, point), across)) < clearMm,
    );
}

/**
 * The middle of the widest stretch of leather through a point, one way across
 * the piece, between its edges and the lines given, where `usable`. The first
 * of two alike.
 *
 * ponytail: one straight cut, not a pole of inaccessibility. Through the
 * centre of area it lands on the leather whenever leather crosses there, which
 * the centre guarantees for the outline; a cut-out spanning the whole width
 * there would leave none, and then nothing is marked. A true pole is the way
 * out if a piece ever needs it.
 */
function widestSpanMiddle(
  material: Material,
  through: Vec2,
  way: Vec2,
  lines: readonly Path[],
  usable: (middle: Vec2) => boolean = () => true,
): Vec2 | null {
  const box = PathOps.bbox(material.outer!)!;
  // Past the outline on both sides, wherever on the piece the point is.
  const reach = Math.hypot(box.maxX - box.minX, box.maxY - box.minY) + 1;
  const along = (mm: Mm): Vec2 => Vec2Ops.add(through, Vec2Ops.scale(way, mm));
  const across = polyline([along(-reach), along(reach)], false);
  const crossings = [material.outer!, ...material.holes, ...lines]
    .flatMap((line) =>
      intersectPaths(across, line).map((hit) => Vec2Ops.dot(Vec2Ops.sub(hit.point, through), way)),
    )
    .sort((a, b) => a - b);

  let best: Vec2 | null = null;
  let widest = 0;
  for (let i = 0; i + 1 < crossings.length; i++) {
    const width = crossings[i + 1]! - crossings[i]!;
    const middle = along((crossings[i]! + crossings[i + 1]!) / 2);
    if (width > widest + EPS_LENGTH && isOnMaterial(material, middle) && usable(middle)) {
      widest = width;
      best = middle;
    }
  }
  return best;
}
