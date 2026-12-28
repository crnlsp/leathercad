import { EPS_LENGTH, approxLte, type Mm } from '@leathercad/core';
import {
  PathOps,
  RectOps,
  SegmentOps,
  Vec2Ops,
  subPath,
  type Path,
  type Rect,
  type Vec2,
} from '@leathercad/geometry';

import type { ResolvedFeature, ResolvedPart } from './evaluate.js';
import type { FeatureId, Tooth } from './feature.js';
import type { HardwareWidths } from './hardware.js';
import { punchedBy, type PunchedHole } from './material.js';
import type { StitchHole } from './stitch.js';
import { toothOutline, toothReachMm } from './tooth.js';

/**
 * What a punched hole cuts into besides the leather's edge (9.23a): the
 * stitching, a fold, or another punched hole — or, where the hole clears it,
 * what the cap of its hardware covers (9.23b). The edge is `edgeClearance`'s,
 * for both.
 *
 * Measured from the rim, on the geometry as it resolves: a mirrored hole where
 * its mirror puts it, a fold with an allowance at its crease in the middle of
 * the strip (9.1b). **Touching is not hitting**: a rim within `EPS_LENGTH` of a
 * thing leaves it whole.
 */
export interface HardwareHit {
  /**
   * What reaches it: the hole itself, or only the cap on it. Between two holes,
   * the two holes, or only a cap on either.
   */
  readonly by: 'hole' | 'cap';
  /**
   * - `stitch-holes`: it cuts stitch holes away.
   * - `stitch-line`: it cuts the thread between two of them, or a line that has
   *   no holes yet. Never said beside `stitch-holes` of the same line, which
   *   says where in `thread`.
   * - `fold`: the leather is folded through it.
   * - `hole`: the two cut as one slot.
   */
  readonly with: 'stitch-holes' | 'stitch-line' | 'fold' | 'hole';
  /** The hole set, line, fold or punched hole it cuts into. */
  readonly other: FeatureId;
  /** The stitch holes cut away; otherwise the centres of this feature's holes at fault. */
  readonly points: readonly Vec2[];
  /** With `stitch-holes`: the centres of its other holes, which cut the same line's thread. */
  readonly thread?: readonly Vec2[];
}

type Resolved = Extract<ResolvedFeature, { ok: true }>;

/**
 * What each punched hole of a part cuts into, in the parts list's order. A
 * feature that hits nothing has no entry. Two holes that meet are said once,
 * on the later; a row's own neighbours are `HOLES_OVERLAP`'s.
 *
 * A hole that hits a thing silences its own cap's for it: the worse of the two
 * is what there is to say. The other holes of a row still have theirs, so a row
 * can hit one thing by both. A line of stitching is one thing, its holes and
 * the thread between them.
 *
 * Hidden features are read like any other, as every rule reads them.
 */
export function hardwareHits(
  part: ResolvedPart,
  widthOf: HardwareWidths,
): ReadonlyMap<FeatureId, readonly HardwareHit[]> {
  const resolved = part.features.filter((entry): entry is Resolved => entry.ok);
  const punched = resolved.flatMap((entry) => {
    const all = punchedBy(entry);
    if (all.length === 0) return [];
    const holes = circlesOf(all);
    const widthMm = widthOf(entry.feature);
    const box = RectOps.fromPoints(all.map(({ centre }) => centre))!;
    const { path, feature } = entry;
    return [{ id: feature.id, path, box, widthMm, holes, caps: capsOn(holes, widthMm) }];
  });
  const [first] = punched;
  if (first === undefined) return NO_HITS;

  // Kept while every shape it was found from is the same object, as the other
  // findings are (PERF-005), and every cap as wide: a mirrored hole's changes
  // with its original, which may be on another piece.
  const from = resolved.flatMap((entry) => [
    entry.feature.id,
    entry.path,
    entry.holes,
    widthOf(entry.feature),
  ]);
  const known = kept.get(first.path);
  if (known?.from.length === from.length && known.from.every((each, i) => each === from[i])) {
    return known.hits;
  }

  const sewn = stitchingIn(resolved);
  const folds = resolved.flatMap(({ feature, path }) =>
    feature.kind === 'fold-line' ? [{ id: feature.id, edges: edgesOf(path) }] : [],
  );
  const hits = new Map<FeatureId, readonly HardwareHit[]>();
  punched.forEach((each, i) => {
    const bare = each.caps === each.holes;
    const found = [
      ...sewn.flatMap((stitching) =>
        hitsBy(each, bare, (circles) => stitchingHit(circles, stitching)),
      ),
      ...folds.flatMap(({ id: other, edges }) =>
        hitsBy(each, bare, (circles) => hitAt('fold', other, over(circles, edges))),
      ),
    ];
    // Counted apart, so that what lies under one wide cap hides no two holes
    // that cut as one. Those are the worse, and end the search; once the caps
    // are as many as are said, only holes are left to ask of.
    const met = { hole: 0, cap: 0 };
    for (const earlier of punched.slice(0, i)) {
      if (met.hole === MOST_HOLES_MET) break;
      const alone = met.cap === MOST_HOLES_MET || (bare && earlier.caps === earlier.holes);
      const [mine, theirs] = alone ? [each.holes, earlier.holes] : [each.caps, earlier.caps];
      // Of thousands of pairs hardly any are near: nothing is made for the rest.
      if (!near(each.box, earlier.box, radiusOf(mine) + radiusOf(theirs))) continue;
      const meeting = hitsBy(each, alone, (circles, by) => {
        const others = by === 'hole' ? earlier.holes : earlier.caps;
        return hitAt('hole', earlier.id, struck(circles, others, radiusOf(circles), holesMeet));
      });
      for (const hit of meeting) met[hit.by]++;
      found.push(...meeting);
    }
    if (found.length > 0) hits.set(each.id, found);
  });
  kept.set(first.path, { from, hits });
  return hits;
}

/**
 * The most other holes one is said to meet, the first in the parts list's order;
 * and the most its cap is, besides. No design has a hole in more, but a damaged
 * file can heap thousands in one spot, and every pair of those is more than can
 * be listed, or held.
 */
export const MOST_HOLES_MET = 32;

const NO_HITS: ReadonlyMap<FeatureId, readonly HardwareHit[]> = new Map();

/** By the path of the part's first punched feature, which is new when that feature is. */
const kept = new WeakMap<
  Path,
  { readonly from: readonly unknown[]; readonly hits: ReturnType<typeof hardwareHits> }
>();

/** A feature's holes, or the caps on them: circles of one size, in clusters. */
type Circles = readonly Cluster<PunchedHole>[];

/** A hit before it is known whether the hole or its cap made it. */
type Struck = Omit<HardwareHit, 'by'>;

/**
 * The caps on these holes, for hardware this wide: the holes themselves where
 * none is said, or it is no wider. The two are the same object then, and only
 * then. Only a file or a hole scaled by itself has hardware narrower than its
 * hole (`fastenerCovers`), and the hole is the wider circle all the same.
 */
function capsOn(holes: Circles, widthMm: Mm | undefined): Circles {
  if (widthMm === undefined || widthMm / 2 <= radiusOf(holes)) return holes;
  const cap = ({ centre }: PunchedHole): PunchedHole => ({ centre, radiusMm: widthMm / 2 });
  // About the same centres, so in the same boxes.
  return holes.map(({ box, members }) => ({ box, members: members.map(cap) }));
}

/** A feature's holes, how wide their hardware is, and the caps that makes. */
interface Punched {
  readonly holes: Circles;
  readonly widthMm: Mm | undefined;
  readonly caps: Circles;
}

/**
 * What one thing is hit by: the holes, then the caps of the holes that hit none
 * of it themselves. `bare` where only the holes are to be asked.
 *
 * All the caps are asked first. They are never the narrower, so what they are
 * clear of the holes are, and hardly anything is near: nothing more is asked.
 */
function hitsBy(
  { holes, widthMm, caps }: Punched,
  bare: boolean,
  hit: (circles: Circles, by: HardwareHit['by']) => readonly Struck[],
): readonly HardwareHit[] {
  if (bare) return saidBy('hole', hit(holes, 'hole'));
  const covered = hit(caps, 'cap');
  if (covered.length === 0) return [];
  const cut = hit(holes, 'hole');
  if (cut.length === 0) return saidBy('cap', covered);
  const clear = clearOf(holes, (some) => hit(some, 'hole').length > 0);
  return [...saidBy('hole', cut), ...saidBy('cap', hit(capsOn(clear, widthMm), 'cap'))];
}

const saidBy = (by: HardwareHit['by'], hits: readonly Struck[]): readonly HardwareHit[] =>
  hits.map((hit) => ({ by, ...hit }));

/** Those of some holes, any of which hits a thing, that do not hit it themselves. */
function clearOf(holes: Circles, hits: (some: Circles) => boolean): Circles {
  // A rivet is the one that does: only a row has others to look for.
  if (isOne(holes)) return [];
  return holes.flatMap((cluster) =>
    hits([cluster])
      ? circlesOf(cluster.members.filter((hole) => !hits(circlesOf([hole]))))
      : [cluster],
  );
}

const circlesOf = (holes: readonly PunchedHole[]): Circles =>
  clustersOf(holes, ({ centre }) => centre);

const isOne = (holes: Circles): boolean => holes.length === 1 && holes[0]?.members.length === 1;

/** A hit on one thing by these circles; none where there are none. */
const hitAt = (
  what: 'fold' | 'hole',
  other: FeatureId,
  circles: readonly PunchedHole[],
): readonly Struck[] =>
  circles.length === 0 ? [] : [{ with: what, other, points: circles.map(({ centre }) => centre) }];

/** A stitch line and the hole sets along it: one row of sewing. */
interface Stitching {
  /** What a cut thread is said of: the line, or the set where the part has no line for it. */
  readonly id: FeatureId;
  /** What is sewn: from the first hole to the last of each set, or a line with no holes, whole. */
  readonly threads: readonly Edge[];
  readonly sets: readonly {
    readonly id: FeatureId;
    readonly tooth: Tooth | undefined;
    readonly holes: readonly Cluster<StitchHole>[];
  }[];
}

function stitchingIn(resolved: readonly Resolved[]): readonly Stitching[] {
  const lines = resolved.filter((entry) => entry.feature.kind === 'stitch-line');
  const byId = new Map<FeatureId, Stitching>();
  for (const { feature, path, holes } of resolved) {
    // A row of round holes is punched, not sewn.
    if (holes === undefined || holes.radiusMm !== undefined) continue;
    const id = lines.find((line) => sameLine(line.path, path))?.feature.id ?? feature.id;
    const before = byId.get(id);
    const set = {
      id: feature.id,
      tooth: holes.tooth,
      holes: clustersOf(holes.holes, (hole) => hole.point),
    };
    byId.set(id, {
      id,
      threads: [...(before?.threads ?? []), ...edgesOf(threadOf(path, holes.holes))],
      sets: [...(before?.sets ?? []), set],
    });
  }
  for (const { feature, path } of lines) {
    if (!byId.has(feature.id))
      byId.set(feature.id, { id: feature.id, threads: edgesOf(path), sets: [] });
  }
  return [...byId.values()];
}

/**
 * The stretch of an open line its holes sew: an end left clear by an offset is
 * not stitched (Q47), and is where a maker makes room for a rivet.
 */
function threadOf(path: Path, holes: readonly StitchHole[]): Path {
  const [first, last] = [holes[0], holes.at(-1)];
  return path.closed || first === undefined || last === undefined || first === last
    ? path
    : subPath(path, first.alongMm, last.alongMm);
}

/**
 * Whether two paths are one line, drawn the same way. A hole set's path *is*
 * its line's, but a mirrored set follows the set it mirrors, so nothing but
 * where it lies says which mirrored line it is on.
 */
function sameLine(a: Path, b: Path): boolean {
  if (a === b) return true;
  if (a.closed !== b.closed || a.segments.length !== b.segments.length) return false;
  return a.segments.every((segment, i) =>
    [0, 1 / 3, 1].every((t) =>
      Vec2Ops.equals(SegmentOps.pointAt(segment, t), SegmentOps.pointAt(b.segments[i]!, t)),
    ),
  );
}

function stitchingHit(holes: Circles, { id, threads, sets }: Stitching): readonly Struck[] {
  const cutAway = sets.flatMap(({ id: other, tooth, holes: stitches }) => {
    const reachMm = tooth === undefined ? 0 : toothReachMm(tooth);
    const cut = struck(stitches, holes, reachMm, (stitch, hole) =>
      cutsStitchHole(hole, stitch, tooth),
    );
    return cut.length === 0 ? [] : [{ other, tooth, cut }];
  });
  // A rivet is one hole, and has been said: only a row has others to look for.
  const [first] = cutAway;
  const onThread =
    first !== undefined && isOne(holes)
      ? []
      : over(holes, threads).filter(
          (hole) =>
            !cutAway.some(({ cut, tooth }) =>
              cut.some((stitch) => cutsStitchHole(hole, stitch, tooth)),
            ),
        );
  const thread = onThread.map(({ centre }) => centre);
  if (first === undefined) {
    return thread.length === 0 ? [] : [{ with: 'stitch-line', other: id, points: thread }];
  }
  return cutAway.map((each) => ({
    with: 'stitch-holes',
    other: each.other,
    points: each.cut.map((stitch) => stitch.point),
    // Said once, of the first set.
    ...(each === first && thread.length > 0 ? { thread } : {}),
  }));
}

/** A stitch hole is its point, or its tooth's outline where the iron is said. */
function cutsStitchHole(
  { centre, radiusMm }: PunchedHole,
  stitch: StitchHole,
  tooth: Tooth | undefined,
): boolean {
  const apartMm = Vec2Ops.dist(centre, stitch.point);
  if (inside(apartMm, radiusMm)) return true;
  if (tooth === undefined || !inside(apartMm, radiusMm + toothReachMm(tooth))) return false;
  if (tooth.kind === 'round') return true;
  const cut = toothOutline(stitch, tooth);
  return (
    inside(PathOps.distanceToPath(cut, centre), radiusMm) || PathOps.containsPoint(cut, centre)
  );
}

const holesMeet = (a: PunchedHole, b: PunchedHole): boolean =>
  inside(Vec2Ops.dist(a.centre, b.centre), a.radiusMm + b.radiusMm);

/**
 * One segment of a line, and the box round it. A stitch line round a piece has
 * every rivet in its box and hardly any near a segment's.
 */
interface Edge {
  readonly path: Path;
  readonly box: Rect;
}

const edgesOf = (path: Path): readonly Edge[] =>
  path.segments.map((segment) => ({
    path: PathOps.open([segment]),
    box: SegmentOps.bbox(segment),
  }));

/** The holes whose rim one of these edges passes inside. */
function over(holes: Circles, edges: readonly Edge[]): readonly PunchedHole[] {
  return holes.flatMap((cluster) => {
    const nearby = edges.filter(({ box }) => near(cluster.box, box, radiusOf(holes)));
    return cluster.members.filter(({ centre, radiusMm }) =>
      nearby.some(({ path }) => inside(PathOps.distanceToPath(path, centre), radiusMm)),
    );
  });
}

/** Nearer than `limitMm`, and not level with it. */
function inside(distanceMm: Mm, limitMm: Mm): boolean {
  return !approxLte(limitMm, distanceMm, EPS_LENGTH);
}

/**
 * Neighbours along a line, and the box round them. Boxes are compared first
 * and only what is in two near ones is measured, so two hundred rivets on
 * three thousand stitch holes are not six hundred thousand distances.
 */
interface Cluster<T> {
  readonly box: Rect;
  readonly members: readonly T[];
}

const CLUSTER_SIZE = 32;

function clustersOf<T>(all: readonly T[], at: (member: T) => Vec2): readonly Cluster<T>[] {
  const clusters: Cluster<T>[] = [];
  for (let i = 0; i < all.length; i += CLUSTER_SIZE) {
    const members = all.slice(i, i + CLUSTER_SIZE);
    clusters.push({ box: RectOps.fromPoints(members.map(at))!, members });
  }
  return clusters;
}

/**
 * Whether two boxes come within `withinMm` of each other. Compared as they
 * are: a hit is inside its limit by `EPS_LENGTH`, far more than the rounding
 * here, so none is missed. It is asked for every pair, so it makes no box.
 */
function near(a: Rect, b: Rect, withinMm: Mm): boolean {
  return (
    a.minX - withinMm <= b.maxX &&
    b.minX - withinMm <= a.maxX &&
    a.minY - withinMm <= b.maxY &&
    b.minY - withinMm <= a.maxY
  );
}

/** The targets a hole hits, each once and in their own order. `reachMm` is how far a target extends. */
function struck<T>(
  targets: readonly Cluster<T>[],
  holes: Circles,
  reachMm: Mm,
  hits: (target: T, hole: PunchedHole) => boolean,
): readonly T[] {
  const withinMm = reachMm + radiusOf(holes);
  return targets.flatMap((cluster) => {
    const nearby = holes.filter((each) => near(cluster.box, each.box, withinMm));
    if (nearby.length === 0) return [];
    return cluster.members.filter((target) =>
      nearby.some((each) => each.members.some((hole) => hits(target, hole))),
    );
  });
}

/** How big a feature's holes are: all of them are one size. */
function radiusOf(holes: Circles): Mm {
  return holes[0]?.members[0]?.radiusMm ?? 0;
}
