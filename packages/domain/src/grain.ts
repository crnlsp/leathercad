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
import type { Feature, PartId } from './feature.js';
import {
  distanceToEdge,
  isOnMaterial,
  materialOf,
  punchedHoles,
  type Material,
} from './material.js';

/**
 * Where a piece's grain arrow goes (9.22, E5): a fact, derived on every
 * evaluation and never stored. How long the arrow is drawn, and its heads, are
 * the theme's (`render`), in true millimetres.
 */
export interface GrainMark {
  readonly partId: PartId;
  /** On the leather: the outline's centre of area, unless that is off it or beside its edge, on a fold along the grain, or on a hole. */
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
    ? offTheEdge(material, centre, direction)
    : widestSpanMiddle(material, centre, { x: 1, y: 0 }, []);
  if (onLeather === null) return null;
  const folds = foldsAlong(part, onLeather, direction);
  const clearOfFolds =
    folds.length === 0
      ? onLeather
      : (widestSpanMiddle(material, onLeather, Vec2Ops.perp(direction), folds) ?? onLeather);
  const point = clearOfHoles(part, material, clearOfFolds, direction);
  return {
    partId: part.part.id,
    point,
    direction,
    roomMm: distanceToEdge(material, point),
  };
}

/** Under this much room, about, the theme's arrow is shorter than its two heads (`GRAIN_ARROW`). */
const BOTH_HEADS_ROOM_MM = 6;

/**
 * `centre`, or, where it is too near an edge for an arrow to be read, the
 * middle of the leather across it, whichever way has more room: a curved
 * strip's centre of area can be on the leather and beside its inner edge.
 * `centre` still where neither has more, as on a piece narrow all along.
 */
function offTheEdge(material: Material, centre: Vec2, direction: Vec2): Vec2 {
  let best = centre;
  let roomMm = distanceToEdge(material, centre);
  if (roomMm >= BOTH_HEADS_ROOM_MM) return centre;
  for (const way of [Vec2Ops.perp(direction), direction]) {
    const middle = widestSpanMiddle(material, centre, way, []);
    const there = middle === null ? 0 : distanceToEdge(material, middle);
    if (middle !== null && there > roomMm + EPS_LENGTH) [best, roomMm] = [middle, there];
  }
  return best;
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

/** How much of the mark's room the theme's arrow takes (`GRAIN_ARROW.ofRoom`), held together there too. */
const OF_ROOM = 0.6;

/** Kept between a hole's rim and the arrow, whose heads are wider than its line. */
const CLEAR_OF_HOLE_MM = 2;

/** A stitch hole as paper marks it (`STITCH_HOLE_MARKER_DIAMETER_MM`, in `export`). */
const STITCH_MARK_RADIUS_MM = 0.5;

/**
 * `point`, or, where an arrow there would run over a hole, the middle of the
 * longest stretch along the grain between the edges and the holes. That keeps
 * it beside a fold it was moved off. `point` still where no such stretch holds
 * an arrow. A cut-out needs no say here: the arrow is never longer than its
 * room, which is measured to cut-outs as to the outline.
 */
function clearOfHoles(part: ResolvedPart, material: Material, point: Vec2, direction: Vec2): Vec2 {
  const holes = holesAlong(part, point, direction);
  const isClear = (at: Vec2): boolean => {
    const roomMm = distanceToEdge(material, at);
    return holes.every(
      ({ centre, clearMm, ofRoom }) =>
        Vec2Ops.dist(centre, at) > clearMm + Math.min(ofRoom * roomMm, LONGEST_REACH_MM),
    );
  };
  if (isClear(point)) return point;
  const moved = widestSpanMiddle(
    material,
    point,
    direction,
    holes.map(({ centre, clearMm }) => circle(centre, clearMm)),
    (at) => holes.every(({ centre, clearMm }) => Vec2Ops.dist(centre, at) >= clearMm),
  );
  return moved !== null && isClear(moved) ? moved : point;
}

/** A hole the arrow must miss: its centre, and how far from it is clear of its rim. */
interface HoleToClear {
  readonly centre: Vec2;
  readonly clearMm: Mm;
  /** The share of its room the arrow is taken to reach: all of it by a punched hole. */
  readonly ofRoom: number;
}

/**
 * The holes on the arrow's own line: a strap's adjustment holes, down its
 * middle as its grain is, or a divider sewn across a pocket's. Stitching that
 * follows an edge is left out: every sewn piece has it, and the arrow's room
 * already keeps it from that.
 */
function holesAlong(part: ResolvedPart, point: Vec2, direction: Vec2): readonly HoleToClear[] {
  const across = Vec2Ops.perp(direction);
  const punched = punchedHoles(part).map(({ centre, radiusMm }) => ({
    centre,
    clearMm: radiusMm + CLEAR_OF_HOLE_MM,
    ofRoom: 1,
  }));
  const sewn = part.features.flatMap((entry) =>
    entry.ok && entry.feature.kind === 'stitch-hole-set' && !followsAnEdge(part, entry.feature)
      ? (entry.holes?.holes ?? []).map((hole) => ({
          centre: hole.point,
          clearMm: STITCH_MARK_RADIUS_MM + CLEAR_OF_HOLE_MM,
          ofRoom: OF_ROOM,
        }))
      : [],
  );
  return [...punched, ...sewn].filter(
    ({ centre, clearMm }) => Math.abs(Vec2Ops.dot(Vec2Ops.sub(centre, point), across)) < clearMm,
  );
}

/**
 * Whether stitching runs along an edge: its line is derived from an outline or
 * a cut-out, or an outline was grown from its line. A line drawn on its own,
 * wherever it is, does not.
 */
function followsAnEdge(part: ResolvedPart, stitching: Feature): boolean {
  const byId = new Map(part.features.map(({ feature }) => [feature.id, feature]));
  for (
    let at: Feature | undefined = stitching;
    at !== undefined;
    at = at.source.kind === 'derived' ? byId.get(at.source.sourceId) : undefined
  ) {
    const { id } = at;
    if (at.kind === 'cut-contour') return true;
    if (
      part.features.some(
        ({ feature }) =>
          feature.kind === 'cut-contour' &&
          feature.source.kind === 'derived' &&
          feature.source.sourceId === id,
      )
    )
      return true;
  }
  return false;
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
