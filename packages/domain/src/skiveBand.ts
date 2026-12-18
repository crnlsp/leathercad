import type { Mm } from '@leathercad/core';
import { PathOps, type Path } from '@leathercad/geometry';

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
 */
export function skiveHatch(edge: Path, inner: Path, stepMm: Mm): readonly Path[] {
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
    if (to !== null) ticks.push(PathOps.polyline([from, to.point], false));
  }
  return ticks;
}
