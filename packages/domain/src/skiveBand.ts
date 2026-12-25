import { EPS_LENGTH, type Mm } from '@leathercad/core';
import {
  PathOps,
  RectOps,
  Vec2Ops,
  intersectPaths,
  type Path,
  type Vec2,
} from '@leathercad/geometry';

/**
 * The hatching across a skive band (9.21): ticks from its inner edge to the
 * edge it runs along, at most `stepMm` apart along the inner edge.
 *
 * Each tick runs from a point on the inner edge to the nearest point of the
 * edge, so it never leaves the band and is never longer than the band is
 * wide: the inner edge is an offset, every point of it that far from some
 * point of the edge. Along the run it is square to both and exactly that
 * long. At the end of a partial run whose inset consumed a corner arc — a
 * pocket's mouth skived from the middle of a 3 mm corner, 10 mm in — the end
 * tick reaches the run's end, nearer. An open band has a tick at each end,
 * which closes it.
 *
 * A tick stops at each of the `openings` and goes on past it: there is no
 * leather to thin in a buckle's slot or a punched hole (9.31).
 */
export function skiveHatch(
  edge: Path,
  inner: Path,
  stepMm: Mm,
  openings: readonly Path[] = [],
): readonly Path[] {
  if (!(Number.isFinite(stepMm) && stepMm > 0)) {
    throw new RangeError(`skiveHatch: stepMm must be a positive number, received ${stepMm}`);
  }
  const measure = PathOps.measure(inner);
  const along = measure.totalLength();
  const gaps = Math.max(1, Math.ceil(along / stepMm));
  // A closed band's last tick would land on its first.
  const count = inner.closed ? gaps : gaps + 1;

  const ticks: Path[] = [];
  for (let i = 0; i < count; i++) {
    const from = measure.pointAtDistance((along * i) / gaps);
    const to = PathOps.closestPointOnPath(edge, from);
    if (to !== null) ticks.push(...onLeather(from, to.point, openings));
  }
  return ticks;
}

/** The stretches of a tick outside every opening; the whole of it where none is in its way. */
function onLeather(from: Vec2, to: Vec2, openings: readonly Path[]): readonly Path[] {
  const tick = PathOps.polyline([from, to], false);
  const box = PathOps.bbox(tick);
  const inTheWay = openings.filter((opening) => {
    const other = PathOps.bbox(opening);
    return box !== null && other !== null && RectOps.intersects(box, other);
  });
  if (inTheWay.length === 0) return [tick];

  const stops = [
    from,
    ...inTheWay
      .flatMap((opening) => intersectPaths(tick, opening).map((hit) => hit.point))
      .sort((a, b) => Vec2Ops.dist(from, a) - Vec2Ops.dist(from, b)),
    to,
  ];
  return stops.slice(1).flatMap((stop, i) => {
    const start = stops[i]!;
    const middle = Vec2Ops.midpoint(start, stop);
    return Vec2Ops.dist(start, stop) <= EPS_LENGTH ||
      inTheWay.some((opening) => PathOps.containsPoint(opening, middle))
      ? []
      : [PathOps.polyline([start, stop], false)];
  });
}
