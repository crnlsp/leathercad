import { EPS_LENGTH, QUANTUM_MM, approxGte, approxLte, type Mm } from '@leathercad/core';
import { PathOps, Vec2Ops, reachAcross, turning, type Path } from '@leathercad/geometry';

import {
  findFeature,
  type Feature,
  type FeatureId,
  type GussetJoint,
  type Part,
  type Project,
  type Seam,
  type SeamSide,
} from './feature.js';
import type { GussetFitObstacle, GussetReadingObstacle } from './problems/index.js';
import {
  distanceInto,
  stretchBounds,
  stretchPath,
  type StitchedLine,
  type StretchBounds,
} from './seamStretch.js';

/**
 * How long a gusset must be along its seam (9.1c).
 *
 * A gusset is a straight strip sewn round a panel. What is sewn is hole to
 * hole, so its length is compared along the two **stitch lines**, never the cut
 * edges. The strip bends about its middle; the panel stays flat. So the strip
 * needs the panel's length, and for each radian the panel turns, the distance
 * the strip's middle runs outside the panel's stitch line — which is what
 * `gussetSetOutMm` says for each way of joining the two. On a straight seam
 * nothing turns and the two lengths are the same. The working, its sources and
 * what it leaves out are in docs/geometry.md §9b.
 */

/** A feature as it resolved, as much of it as a gusset is read from. */
export interface Resolved extends StitchedLine {
  readonly feature: Feature;
}

/** A feature as it resolves, or undefined when it is missing or failed. */
export type FindResolved = (id: FeatureId) => Resolved | undefined;

/**
 * How far outside the panel's stitch line the middle of the gusset's leather
 * runs: negative inside it.
 *
 * `marginMm` is the panel's stitch line to its cut edge, `gussetMm` the
 * gusset's thickness. The panel's own thickness is in none of them: it stays
 * flat, so it changes how wide the gusset must be and never how long.
 */
export function gussetSetOutMm(joint: GussetJoint, marginMm: Mm, gussetMm: Mm): Mm {
  if (!(Number.isFinite(gussetMm) && gussetMm > 0)) {
    throw new RangeError(`gussetSetOutMm: gussetMm must be more than zero, received ${gussetMm}`);
  }
  if (!(Number.isFinite(marginMm) && marginMm >= 0)) {
    throw new RangeError(`gussetSetOutMm: marginMm must be zero or more, received ${marginMm}`);
  }
  switch (joint) {
    case 'turned':
      return 0;
    case 'on-panel':
      return marginMm - gussetMm / 2;
    case 'round-panel':
      return marginMm + gussetMm / 2;
  }
}

/** What a seam reads of its gusset, or the one thing that stops it. */
export type GussetReading =
  | {
      readonly kind: 'reading';
      readonly gusset: Part;
      readonly panel: Part;
      /** The panel's stretch along its stitching. */
      readonly panelMm: Mm;
      /** The gusset's stretch along its stitching, as it is now. */
      readonly gussetMm: Mm;
      /** What the gusset's stretch must be. */
      readonly neededMm: Mm;
      /** `neededMm − gussetMm`: how much longer the gusset must be, or shorter below zero. */
      readonly differenceMm: Mm;
    }
  | {
      readonly kind: 'not-read';
      /** What stops the reading, or, of a gusset to be fitted, what stops the fit. */
      readonly why: GussetFitObstacle;
      /** The two pieces, where they are still in the project. */
      readonly gusset: Part | undefined;
      readonly panel: Part | undefined;
    };

/** A reading, and what a fit and a hole-by-hole check need beside it. */
export interface GussetMeasure {
  readonly reading: Extract<GussetReading, { kind: 'reading' }>;
  /** The gusset's stretch, as it is walked. */
  readonly run: Path;
  /** As `gussetSetOutMm`: what the gusset's leather is measured outside the panel's line by. */
  readonly setOutMm: Mm;
  /**
   * How much further the gusset has gone than the panel where the panel's
   * stitching is `alongMm` along its line, as it is drawn.
   */
  readonly aheadAt: (alongMm: Mm) => Mm;
}

/**
 * Measures a seam's gusset, from features already resolved. Null when the seam
 * names none. `gussetReading` is what everything but evaluation reads.
 */
export function measureGusset(
  project: Project,
  seam: Seam,
  find: FindResolved,
): GussetMeasure | Extract<GussetReading, { kind: 'not-read' }> | null {
  if (seam.gusset === undefined) return null;
  const { side, joint } = seam.gusset;
  const [ofGusset, ofPanel] = side === 'a' ? [seam.a, seam.b] : [seam.b, seam.a];
  const gusset = findFeature(project, ofGusset.holeSetId)?.part;
  const panel = findFeature(project, ofPanel.holeSetId)?.part;
  const not = (why: GussetReadingObstacle) => ({ kind: 'not-read', why, gusset, panel }) as const;

  if (gusset === undefined || panel === undefined) return not('side-missing');
  if (gusset.id === panel.id) return not('same-piece');
  if (joint === undefined) return not('joint-not-said');
  // One side takes its length from the other, so there is nothing to compare.
  if (ofGusset.stretch.kind === 'from' || ofPanel.stretch.kind === 'from') {
    return not('length-follows');
  }
  const own = lineOf(ofGusset, find);
  const other = lineOf(ofPanel, find);
  if (own === null || other === null) return not('side-missing');

  const run = stretchPath(own.path, own.at);
  /** `aheadBy`: how much further the gusset has gone than the panel, `s` along its stretch. */
  const measured = (setOutMm: Mm, aheadBy: (s: Mm) => Mm): GussetMeasure => {
    const neededMm = other.at.lengthMm + aheadBy(other.at.lengthMm);
    return {
      reading: {
        kind: 'reading',
        gusset,
        panel,
        panelMm: other.at.lengthMm,
        gussetMm: own.at.lengthMm,
        neededMm,
        differenceMm: neededMm - own.at.lengthMm,
      },
      run,
      setOutMm,
      aheadAt: (alongMm) => aheadBy(distanceInto(other.at, other.path.closed, alongMm)),
    };
  };
  // One line on the other: how either bends is the same for both.
  if (joint === 'turned') return measured(0, () => 0);

  const gussetMm = gusset.leatherThicknessMm;
  if (gussetMm === undefined) return not('thickness-not-said');
  // Its leather is taken to run straight before it is bent round.
  if (!runsStraight(run)) return not('gusset-not-straight');
  const margin = marginOf(ofPanel.holeSetId, project, find);
  if (margin === null) return not('margin-not-known');
  const turned = turning(stretchPath(other.path, other.at));
  if (turned === null) return not('curve-not-read');

  const outMm = gussetSetOutMm(joint, margin.mm, gussetMm);
  // Round an outward corner the strip is outside the bend, whichever way the
  // line is walked.
  const outward = margin.materialOnLeft !== other.at.backward ? 1 : -1;
  const faces =
    joint === 'on-panel' ? [margin.mm - gussetMm, margin.mm] : [margin.mm, margin.mm + gussetMm];
  // By its faces, not its middle, which can run on the stitch line itself.
  const reachMm = Math.max(...faces.map(Math.abs));
  if (turned.corners.some((rad) => isSharp(rad, reachMm))) return not('sharp-corner');
  for (const { radius, left } of turned.bends) {
    const away = left === outward > 0 ? 1 : -1;
    if (faces.some((face) => !approxGte(radius + away * face, 0, EPS_LENGTH))) {
      return not('bend-too-tight');
    }
  }
  return measured(outMm, (s) => outward * outMm * turned.by(s));
}

/**
 * Whether a corner is one a strip can only be folded or cut round, for leather
 * `awayMm` from it. Taken as an arc its length differs from the mitre's by
 * `d·(2·tan(φ/2) − φ)`; under a
 * quantum the two are one answer, as they are for the hair's turn an outline's
 * rounded points leave between an edge and its corner arc.
 */
function isSharp(rad: number, awayMm: Mm): boolean {
  const turn = Math.abs(rad);
  return !approxLte(awayMm * (2 * Math.tan(turn / 2) - turn), QUANTUM_MM);
}

/** Whether a run lies on the straight line between its ends. */
function runsStraight(run: Path): boolean {
  const [from, to] = [PathOps.start(run), PathOps.end(run)];
  if (from === null || to === null || Vec2Ops.equals(from, to)) return false;
  const reach = reachAcross(run, { through: from, towards: Vec2Ops.perp(Vec2Ops.sub(to, from)) });
  return (
    reach !== null && approxLte(reach.most, 0, QUANTUM_MM) && approxGte(reach.least, 0, QUANTUM_MM)
  );
}

/** A side's stitched line and where its stretch lies on it, or null when it is not all there. */
function lineOf(
  side: SeamSide,
  find: FindResolved,
): { readonly path: Path; readonly at: StretchBounds } | null {
  const entry = find(side.holeSetId);
  if (entry?.feature.kind !== 'stitch-hole-set') return null;
  if (side.stretch.kind === 'whole' && !entry.path.closed) return null;
  const at = stretchBounds(entry, side.stretch);
  return 'missing' in at ? null : { path: entry.path, at };
}

/**
 * How far a hole set's line lies inside its piece's cut edge, and which side of
 * it the leather is on, the way the line is drawn. Null when neither line was
 * made from the other, so nothing says.
 *
 * Followed through mirrors, which keep the distance and the order of the points
 * and change the hand.
 */
function marginOf(
  holeSetId: FeatureId,
  project: Project,
  find: FindResolved,
): { readonly mm: Mm; readonly materialOnLeft: boolean } | null {
  let mirrored = false;
  let feature: Feature | undefined = find(holeSetId)?.feature;
  while (feature?.source.kind === 'derived') {
    const { op, sourceId } = feature.source;
    if (op.type === 'mirror') mirrored = !mirrored;
    else if (op.type === 'offset') {
      const edge = find(sourceId);
      if (edge === undefined || op.side !== 'inward' || !isOuter(edge.feature)) return null;
      return { mm: op.distanceMm, materialOnLeft: isLeftHand(edge.path) !== mirrored };
    } else if (op.type !== 'stitch-holes') return null;
    feature = find(sourceId)?.feature;
  }
  // A drawn stitch line, and an outline made outside it.
  const line = feature === undefined ? undefined : find(feature.id);
  if (line?.path.closed !== true) return null;
  const edge = findFeature(project, line.feature.id)?.part.features.find(
    (f) =>
      isOuter(f) &&
      f.source.kind === 'derived' &&
      f.source.sourceId === line.feature.id &&
      f.source.op.type === 'offset' &&
      f.source.op.side === 'outward',
  );
  if (edge?.source.kind !== 'derived' || edge.source.op.type !== 'offset') return null;
  return { mm: edge.source.op.distanceMm, materialOnLeft: isLeftHand(line.path) !== mirrored };
}

const isOuter = (feature: Feature): boolean =>
  feature.kind === 'cut-contour' && feature.role === 'outer';

const isLeftHand = (path: Path): boolean => PathOps.signedArea(path) > 0;
