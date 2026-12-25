import {
  EPS_POINT,
  QUANTUM_MM,
  approxGte,
  approxLte,
  assertFinite,
  err,
  ok,
  type Mm,
  type Result,
} from '@leathercad/core';

import * as MatOps from '../mat2x3.js';
import { closed, type Path } from '../path/index.js';
import {
  bbox,
  end,
  length as segmentLength,
  line,
  split,
  transform,
  type LineSegment,
  type Segment,
} from '../segment/index.js';
import {
  add,
  angleOf,
  assertFiniteVec,
  closestPointOnSegment,
  dist,
  dot,
  normalise,
  scale,
  sub,
  type Vec2,
} from '../vec2.js';

/** A straight line, and which side of it is moved: the one `towards` points to. */
export interface OpeningLine {
  readonly through: Vec2;
  /** Square to the line, any length but zero. */
  readonly towards: Vec2;
}

/** An outline opened at a line, and where on the original it was parted. */
export interface OpenedPath {
  readonly path: Path;
  /**
   * How far along the original each of the two partings is, ascending. What
   * was at `s` is `distanceMm` further along for each parting before it.
   */
  readonly partedAt: readonly [Mm, Mm];
}

/**
 * Why an outline cannot be opened at a line:
 *
 * - `not-crossed`: the line misses it, or only touches it, or runs along one
 *   of its edges;
 * - `curve-crossed`: an edge the line crosses is an arc or a cubic, and what
 *   the strip between its two halves should be is not one answer;
 * - `crossed-again`: the line leaves the outline and comes back to it, as
 *   across the notch of a U.
 */
export type OpeningRefusal = 'not-crossed' | 'curve-crossed' | 'crossed-again';

/** A stretch of the original on one side of the line. */
interface Stretch {
  readonly segment: Segment;
  readonly moved: boolean;
  /** Where it starts, along the original. */
  readonly startMm: Mm;
}

/**
 * A closed outline cut in two along a straight line, the side `towards` points
 * to moved that way by `distanceMm`, and the gap closed by two straight edges
 * square to the line (9.1b, docs/geometry.md §9a).
 *
 * So the outline is longer by exactly `distanceMm` square to the line, and
 * unchanged along it. An edge that crossed the line square stays one straight
 * edge, `distanceMm` longer; one that crossed it at a slant is parted into two
 * with the straight strip between. A bend finer than the storage quantum is
 * taken for none: an outline turned by an angle its points were rounded to
 * would otherwise gain two corners nobody drew.
 *
 * Total: every closed outline is opened or refused by name. Throws a
 * `RangeError` for a path that is not closed, a line with no direction, or a
 * distance that is not more than zero.
 */
export function openAcross(
  p: Path,
  { through, towards }: OpeningLine,
  distanceMm: Mm,
): Result<OpenedPath, OpeningRefusal> {
  assertFiniteVec(through, 'through');
  assertFiniteVec(towards, 'towards');
  assertFinite(distanceMm, 'distanceMm');
  if (!p.closed) throw new RangeError('openAcross takes a closed path, received an open one');
  if (!(distanceMm > 0)) {
    throw new RangeError(`openAcross: distanceMm must be more than zero, received ${distanceMm}`);
  }
  const away = normalise(towards);

  const stretches: Stretch[] = [];
  let along = 0;
  for (const segment of p.segments) {
    const { least, most } = reachOf(segment, through, away);
    const lengthMm = segmentLength(segment);
    const stays = approxLte(most, 0, EPS_POINT);
    const moves = approxGte(least, 0, EPS_POINT);
    if (stays && moves) {
      // Along the line: on neither side of it. A repeated point is no edge.
      if (lengthMm > EPS_POINT) return err('not-crossed');
    } else if (stays || moves) {
      stretches.push({ segment, moved: moves, startMm: along });
    } else {
      if (segment.kind !== 'line') return err('curve-crossed');
      const from = heightOf(segment.a, through, away);
      const t = from / (from - heightOf(segment.b, through, away));
      const [before, after] = split(segment, t);
      stretches.push(
        { segment: before, moved: from > 0, startMm: along },
        { segment: after, moved: from < 0, startMm: along + lengthMm * t },
      );
    }
    along += lengthMm;
  }

  const partings = stretches.filter(
    (stretch, i) => stretch.moved !== stretches.at(i - 1)!.moved,
  ).length;
  if (partings < 2) return err('not-crossed');
  if (partings > 2) return err('crossed-again');

  const shift = scale(away, distanceMm);
  const moved = MatOps.fromTranslation(shift);
  const edges = new Edges();
  const partedAt: Mm[] = [];
  for (const [i, stretch] of stretches.entries()) {
    const previous = stretches.at(i - 1)!;
    const parted = stretch.moved !== previous.moved;
    if (parted) partedAt.push(stretch.startMm);
    // Parted where the path closes, the strip goes last: the path still starts
    // on the edge it did.
    if (parted && i > 0) edges.addStrip(stripAfter(previous, shift));
    for (const segment of stretch.moved ? transform(stretch.segment, moved) : [stretch.segment]) {
      edges.add(segment);
    }
  }
  const last = stretches.at(-1)!;
  if (last.moved ? !stretches[0]!.moved : stretches[0]!.moved) {
    edges.addStrip(stripAfter(last, shift));
  }

  return ok({ path: closed(edges.all), partedAt: [partedAt[0]!, partedAt[1]!] });
}

/** The straight edge that closes the gap after a stretch. */
function stripAfter(stretch: Stretch, shift: Vec2): LineSegment {
  const at = end(stretch.segment);
  return stretch.moved ? line(add(at, shift), at) : line(at, add(at, shift));
}

/**
 * The opened outline's edges, as they are added. A strip and the edges either
 * side of it become one edge where the three are one straight line.
 */
class Edges {
  readonly all: Segment[] = [];
  /** The points the last edge was joined at, when it is or holds a strip. */
  #joints: readonly Vec2[] | null = null;

  add(segment: Segment): void {
    const last = this.all.at(-1);
    if (this.#joints !== null && last?.kind === 'line' && segment.kind === 'line') {
      const joints = [...this.#joints, segment.a];
      const whole = line(last.a, segment.b);
      if (isStraight(whole, joints)) {
        this.all[this.all.length - 1] = whole;
        this.#joints = null;
        return;
      }
    }
    this.all.push(segment);
    this.#joints = null;
  }

  addStrip(strip: LineSegment): void {
    const last = this.all.at(-1);
    if (last?.kind === 'line') {
      const whole = line(last.a, strip.b);
      if (isStraight(whole, [strip.a])) {
        this.all[this.all.length - 1] = whole;
        this.#joints = [strip.a];
        return;
      }
    }
    this.all.push(strip);
    this.#joints = [];
  }
}

/** Whether an edge passes through these points, to the storage quantum. */
function isStraight(whole: LineSegment, through: readonly Vec2[]): boolean {
  return through.every((point) =>
    approxLte(dist(point, closestPointOnSegment(point, whole.a, whole.b)), QUANTUM_MM),
  );
}

/** How far a point is from the line: positive on the side that moves. */
export function heightOf(point: Vec2, through: Vec2, away: Vec2): Mm {
  return dot(sub(point, through), away);
}

/**
 * How far a path reaches to either side of a line, exactly: `most` on the side
 * `towards` points to, and `least` the other way, below zero when it is past
 * the line there. Null for a path with nothing in it.
 */
export function reachAcross(
  p: Path,
  { through, towards }: OpeningLine,
): { readonly least: Mm; readonly most: Mm } | null {
  assertFiniteVec(through, 'through');
  assertFiniteVec(towards, 'towards');
  if (p.segments.length === 0) return null;
  const away = normalise(towards);
  const each = p.segments.map((segment) => reachOf(segment, through, away));
  return {
    least: Math.min(...each.map((reach) => reach.least)),
    most: Math.max(...each.map((reach) => reach.most)),
  };
}

/** `reachAcross`, of one segment and a unit direction. */
export function reachOf(segment: Segment, through: Vec2, away: Vec2): { least: Mm; most: Mm } {
  if (segment.kind === 'line') {
    const [a, b] = [heightOf(segment.a, through, away), heightOf(segment.b, through, away)];
    return { least: Math.min(a, b), most: Math.max(a, b) };
  }
  // Turned so the moved side is up: its box is then as high as it reaches.
  const upright = MatOps.fromRotationAround(through, Math.PI / 2 - angleOf(away));
  const boxes = transform(segment, upright).map(bbox);
  return {
    least: Math.min(...boxes.map((box) => box.minY)) - through.y,
    most: Math.max(...boxes.map((box) => box.maxY)) - through.y,
  };
}
