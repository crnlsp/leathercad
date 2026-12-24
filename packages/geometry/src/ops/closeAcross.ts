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
import { length as segmentLength, line, transform, type Segment } from '../segment/index.js';
import { add, assertFiniteVec, normalise, perp, dot, scale, sub } from '../vec2.js';
import {
  heightOf,
  reachOf,
  type OpenedPath,
  type OpeningLine,
  type OpeningRefusal,
} from './openAcross.js';

/**
 * Why a band cannot be taken out of an outline at a line. The first three as
 * `openAcross`, and two more:
 *
 * - `too-short`: an edge ends inside the band, so there is a corner in what
 *   would be taken out;
 * - `not-square`: an edge crosses the band at a slant, so its two ends would
 *   not meet.
 */
export type ClosingRefusal = OpeningRefusal | 'too-short' | 'not-square';

/**
 * A closed outline with a band `distanceMm` wide taken out of it along a
 * straight line, on the side `towards` points to, and everything past the band
 * moved back to close the gap (9.1c, docs/geometry.md §9b).
 *
 * What `openAcross` does undone: closing what was opened at the same line by
 * the same distance gives the outline back. Unlike it, only two straight edges
 * square to the line can be closed, because a band may only be taken out where
 * there is nothing in it.
 *
 * `partedAt` is where along the original the band begins on each edge; what was
 * past one is `distanceMm` less far along for each before it.
 *
 * Total, and throws, as `openAcross` does.
 */
export function closeAcross(
  p: Path,
  { through, towards }: OpeningLine,
  distanceMm: Mm,
): Result<OpenedPath, ClosingRefusal> {
  assertFiniteVec(through, 'through');
  assertFiniteVec(towards, 'towards');
  assertFinite(distanceMm, 'distanceMm');
  if (!p.closed) throw new RangeError('closeAcross takes a closed path, received an open one');
  if (!(distanceMm > 0)) {
    throw new RangeError(`closeAcross: distanceMm must be more than zero, received ${distanceMm}`);
  }
  const away = normalise(towards);
  const back = scale(away, -distanceMm);
  const moved = MatOps.fromTranslation(back);

  const edges: Segment[] = [];
  const partedAt: Mm[] = [];
  let along = 0;
  for (const segment of p.segments) {
    const { least, most } = reachOf(segment, through, away);
    const lengthMm = segmentLength(segment);
    const before = approxLte(most, 0, EPS_POINT);
    const beyond = approxGte(least, distanceMm, EPS_POINT);
    if (before) edges.push(segment);
    else if (beyond) edges.push(...transform(segment, moved));
    else {
      // Into the band. Only an edge right across it can be shortened by it.
      const across = approxLte(least, 0, EPS_POINT) && approxGte(most, distanceMm, EPS_POINT);
      if (segment.kind !== 'line') return err('curve-crossed');
      if (!across) return err('too-short');
      const travelled = sub(segment.b, segment.a);
      const slant = Math.abs(dot(travelled, perp(away)) / dot(travelled, away)) * distanceMm;
      if (!approxLte(slant, QUANTUM_MM)) return err('not-square');
      // Nothing left of it would leave its two corners on one another.
      if (approxLte(lengthMm, distanceMm, QUANTUM_MM)) return err('too-short');
      const from = heightOf(segment.a, through, away);
      const outward = from < heightOf(segment.b, through, away);
      const enters = outward ? -from : from - distanceMm;
      partedAt.push(along + (lengthMm * enters) / Math.abs(dot(travelled, away)));
      edges.push(
        outward ? line(segment.a, add(segment.b, back)) : line(add(segment.a, back), segment.b),
      );
    }
    along += lengthMm;
  }

  if (partedAt.length < 2) return err('not-crossed');
  if (partedAt.length > 2) return err('crossed-again');
  return ok({ path: closed(edges), partedAt: [partedAt[0]!, partedAt[1]!] });
}
