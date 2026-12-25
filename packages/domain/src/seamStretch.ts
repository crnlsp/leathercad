import { EPS_LENGTH, approxEq, approxGte, type Mm } from '@leathercad/core';
import { PathOps, subPath, type Path } from '@leathercad/geometry';

import type { SeamAnchor, SeamSide } from './feature.js';

/** A line stitched along, and its corners as distances along it. */
export interface StitchedLine {
  readonly path: Path;
  readonly anchors: readonly (Mm | null)[];
}

/** Where a seam's stretch lies on its line, and which way it is walked. */
export interface StretchBounds {
  /** Where walking starts, along the line as it is drawn. */
  readonly startMm: Mm;
  readonly lengthMm: Mm;
  /** Walked against the way the line is drawn. */
  readonly backward: boolean;
  readonly totalMm: Mm;
  /** How much line there is from the start in that direction. */
  readonly availableMm: Mm;
}

/**
 * Where a side's stretch is, or the anchor that is no longer there.
 *
 * The same anchor twice walks a closed loop once. A stretch that follows the
 * other side's length is as long as `otherLengthMm`, and is not clamped: the
 * caller says when it runs off its line.
 */
export function stretchBounds(
  line: StitchedLine,
  stretch: SeamSide['stretch'],
  otherLengthMm: Mm = 0,
): StretchBounds | { readonly missing: SeamAnchor } {
  const totalMm = PathOps.length(line.path);
  const { closed } = line.path;
  if (stretch.kind === 'whole') {
    return { startMm: 0, lengthMm: totalMm, backward: false, totalMm, availableMm: totalMm };
  }
  const first = stretch.kind === 'between' ? stretch.fromAnchor : stretch.anchor;
  const last = stretch.kind === 'between' ? stretch.toAnchor : first;
  const startMm = anchorDistance(line, first, totalMm);
  const endMm = anchorDistance(line, last, totalMm);
  if (startMm === null) return { missing: first };
  if (endMm === null) return { missing: last };
  const backward =
    stretch.kind === 'from'
      ? stretch.toward === 'previous'
      : !closed && !approxGte(endMm, startMm, EPS_LENGTH);
  const lengthMm =
    stretch.kind === 'from'
      ? otherLengthMm
      : !closed
        ? Math.abs(endMm - startMm)
        : approxEq(startMm, endMm, EPS_LENGTH)
          ? totalMm
          : wrap(endMm - startMm, totalMm);
  const availableMm = closed ? totalMm : backward ? startMm : totalMm - startMm;
  return { startMm, lengthMm, backward, totalMm, availableMm };
}

/** The stretch as an open run, the way it is walked. It must lie on the line. */
export function stretchPath(path: Path, at: StretchBounds): Path {
  const { startMm, lengthMm, backward, totalMm } = at;
  if (path.closed && approxEq(lengthMm, totalMm, EPS_LENGTH)) {
    const loop = PathOps.open([
      ...subPath(path, startMm, totalMm).segments,
      ...subPath(path, 0, startMm).segments,
    ]);
    return backward ? PathOps.reverse(loop) : loop;
  }
  const [from, to] = backward ? [startMm - lengthMm, startMm] : [startMm, startMm + lengthMm];
  const on = (mm: Mm): Mm => (path.closed ? wrap(mm, totalMm) : mm);
  // An end where a closed line closes is its end, not its start.
  const end = on(to);
  const run = subPath(path, on(from), approxEq(end, 0, EPS_LENGTH) ? totalMm : end);
  return backward ? PathOps.reverse(run) : run;
}

/** How far into a stretch a place on its line is, the way it is walked. */
export function distanceInto(at: StretchBounds, closed: boolean, alongMm: Mm): Mm {
  const raw = (at.backward ? -1 : 1) * (alongMm - at.startMm);
  if (!closed) return raw;
  const along = wrap(raw, at.totalMm);
  // All the way round is where it started.
  return approxEq(along, at.totalMm, EPS_LENGTH) ? 0 : along;
}

/** Endpoints follow the current line boundaries; they never add or renumber corners. */
function anchorDistance(line: StitchedLine, anchor: SeamAnchor, total: Mm): Mm | null {
  if (typeof anchor === 'number') return line.anchors[anchor] ?? null;
  if (line.path.closed) return null;
  return anchor === 'start' ? 0 : total;
}

export function wrap(distance: Mm, total: Mm): Mm {
  if (approxEq(total, 0, EPS_LENGTH)) return 0;
  return ((distance % total) + total) % total;
}
