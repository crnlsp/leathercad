import {
  addPart,
  addStitchHoles,
  addStitchLine,
  deleteFeatures,
  fitGusset,
  rectShape,
  removeGussetFit,
  setPartThickness,
  setSeamGusset,
  shapePart,
} from '@leathercad/document';
import {
  evaluate,
  gussetReading,
  seamVerdict,
  type GussetJoint,
  type PartId,
  type Project,
} from '@leathercad/domain';
import { PathOps } from '@leathercad/geometry';
import { describe, expect, it } from 'vitest';

import {
  accept,
  at,
  drawRectangle,
  holesOf,
  movePiece,
  outlineOf,
  punchHardware,
  punchHoles,
  resize,
  sew,
  stitchLeavingOpen,
  stitchOf,
  turnPiece,
} from '../harness/actions.js';
import { Bench, type Action } from '../harness/bench.js';
import { checkMatrixClaims } from '../harness/coverage.js';
import type { Expected } from '../harness/expectDiagnostics.js';

/**
 * A bag of three pieces (P): a front and a back of 160 × 120 with 20 mm bottom
 * corners, and a gusset strip of 40 mm that runs down one side, under the
 * bottom and up the other, stitched 3 mm in along both its long edges. A bag
 * template could start from these same steps.
 *
 * Down a side, along the bottom and up the other, a panel's stitch line is
 * 100 + 120 + 100 mm and two quarters of 17 mm round: 373.41 mm. Holes start
 * 3 mm from each end and run round the corners without stopping at them, so it
 * has 95 gaps of about 3.85 mm. The strip is drawn 360 mm long, 92 gaps.
 */

checkMatrixClaims();

const ALL_ALONG = { kind: 'between', fromAnchor: 'start', toAnchor: 'end' } as const;
/** *Corners › Continuous*: a round corner is sewn round, with no hole held to its middle. */
const STRAIGHT_THROUGH = { corners: 'continuous' } as const;
const GUSSET = 'gusset' as PartId;
const FAR = 'gusset-far-holes';
const NEEDED_TURNED = 320 + 17 * Math.PI;

const panel = (piece: string, x: number): Action[] => [
  addPart(
    shapePart(piece as PartId, outlineOf(piece), piece, {
      ...rectShape(at(x, 0), 160, 120),
      radii: { bottomLeft: 20, bottomRight: 20, topRight: 0, topLeft: 0 },
    } as ReturnType<typeof rectShape>),
  ),
  stitchLeavingOpen(piece, 'top', 3),
  punchHoles(piece, STRAIGHT_THROUGH),
  setPartThickness(piece as PartId, 2),
];

const strip: Action[] = [
  drawRectangle('gusset', { x: 0, y: 200, width: 360, height: 40, name: 'Gusset' }),
  // Its near long edge, and its far one.
  addStitchLine(GUSSET, stitchOf('gusset'), outlineOf('gusset'), 3, {
    kind: 'between',
    fromAnchor: 3,
    toAnchor: 0,
  }),
  punchHoles('gusset', STRAIGHT_THROUGH),
  addStitchLine(GUSSET, 'gusset-far-stitch', outlineOf('gusset'), 3, {
    kind: 'between',
    fromAnchor: 1,
    toAnchor: 2,
  }),
  addStitchHoles(GUSSET, FAR, 'gusset-far-stitch', STRAIGHT_THROUGH),
  setPartThickness(GUSSET, 1.6),
];

const sewn = (id: string, holeSetId: string, to: string, joint: GussetJoint): Action[] => [
  sew({
    id,
    a: { holeSetId, stretch: ALL_ALONG },
    b: { holeSetId: holesOf(to), stretch: ALL_ALONG },
  }),
  setSeamGusset(id, { side: 'a', joint }),
];

const bag = (joint: GussetJoint) =>
  new Bench().do(
    ...panel('front', 0),
    ...panel('back', 200),
    ...strip,
    ...sewn('front-seam', holesOf('gusset'), 'front', joint),
    ...sewn('back-seam', FAR, 'back', joint),
  );

/** One side of the strip has fewer holes than the panel it is sewn to. */
const unpaired = (own: string, panelName: string): Expected => ({
  code: 'SEAM_HOLE_COUNT_MISMATCH',
  severity: 'error',
  on: own,
  related: [holesOf(panelName)],
});
const BOTH_UNPAIRED = [unpaired(holesOf('gusset'), 'front'), unpaired(FAR, 'back')];

const lengthOf = (project: Project): number => {
  const entry = evaluate(project)
    .parts.flatMap((part) => part.features)
    .find((each) => each.feature.id === stitchOf('gusset'));
  if (entry?.ok !== true) throw new Error('the strip’s stitching did not resolve');
  return PathOps.length(entry.path);
};
const differences = (project: Project): number[] =>
  project.seams!.map((seam) => {
    const read = gussetReading(project, seam);
    if (read?.kind !== 'reading') throw new Error('no reading');
    return read.differenceMm;
  });

const behind: Expected = {
  code: 'DRAWN_BEYOND_FIT',
  severity: 'warning',
  on: 'rivet',
  facts: { seamId: 'front-seam' },
  location: 'path',
};

describe('P — a gusset fitted between a front and a back', () => {
  it('SF-P1 · a strip drawn too short does not pair; fitted to one panel, it pairs with both', () => {
    const bench = bag('turned')
      .expect(BOTH_UNPAIRED, 'as drawn, 360 mm')
      .do(fitGusset('front-seam'))
      .expect([], 'fitted');
    expect(lengthOf(bench.project)).toBeCloseTo(NEEDED_TURNED, 9);
    for (const seam of bench.project.seams!) {
      const verdict = seamVerdict(bench.project, seam);
      if (!verdict.ok) throw new Error('not walked');
      expect([verdict.countA, verdict.countB]).toEqual([96, 96]);
      expect(verdict.driftMm).toBeCloseTo(0, 9);
    }
    bench
      .undo()
      .expect(BOTH_UNPAIRED, 'after undo')
      .do(fitGusset('front-seam'), removeGussetFit('front-seam'))
      .expect(BOTH_UNPAIRED, 'with the fit taken off');
    expect(lengthOf(bench.project)).toBe(360);
  });

  it('SF-P2 · fitted, it follows the bag to another size, and moved and turned', () => {
    const bench = bag('turned')
      .do(fitGusset('front-seam'))
      .do(resize('front', { width: 200 }), resize('back', { width: 200 }))
      .expect([], 'a bag 40 mm wider')
      .do(movePiece('gusset', at(30, 25)), turnPiece('gusset', 0.7, at(0, 0)))
      .expect([], 'the strip moved and turned');
    expect(lengthOf(bench.project)).toBeCloseTo(NEEDED_TURNED + 40, 6);
  });

  it('SF-P3 · run round the cut edge it is longer than the panel, and its holes still say they do not pair', () => {
    // The strip's middle is 3.8 mm outside the stitch line: 385.35 mm, 99 gaps to the panel's 95.
    const bench = bag('round-panel')
      .do(fitGusset('front-seam'))
      .expect(BOTH_UNPAIRED, 'as long as it must be, with more holes than the panel');
    expect(differences(bench.project)).toEqual([expect.closeTo(0, 9), expect.closeTo(0, 9)]);
    expect(lengthOf(bench.project)).toBeCloseTo(NEEDED_TURNED + 3.8 * Math.PI, 9);
    // Thinner leather bends closer in; the panel's thickness changes nothing.
    bench.do(setPartThickness(GUSSET, 1));
    expect(lengthOf(bench.project)).toBeCloseTo(NEEDED_TURNED + 3.5 * Math.PI, 9);
    bench.do(setPartThickness('front' as PartId, 3));
    expect(lengthOf(bench.project)).toBeCloseTo(NEEDED_TURNED + 3.5 * Math.PI, 9);
  });

  it('SF-P4 · a rivet drawn on the end that moved is said to be left behind, and only while it is', () => {
    bag('turned')
      .do(punchHardware('gusset', 'other', at(20, 220), 5), fitGusset('front-seam'))
      .expect([], 'with a rivet on the end that stays')
      .do(punchHardware('gusset', 'rivet', at(340, 220), 5))
      .expect([behind], 'with one on the end that moved')
      .do(removeGussetFit('front-seam'))
      .expect(BOTH_UNPAIRED, 'with the fit taken off')
      .undo()
      .expect([behind], 'after undo')
      .do(accept('DRAWN_BEYOND_FIT', 'rivet'))
      .expect([{ ...behind, accepted: true }], 'accepted')
      .do(resize('front', { width: 170 }))
      .expect([behind, unpaired(FAR, 'back')], 'and said again when it moves on');
  });

  it('SF-P5 · with the front gone, a gusset kept as it is still pairs with the back', () => {
    const fitted = () => bag('turned').do(fitGusset('front-seam'));
    fitted()
      .do(deleteFeatures([holesOf('front')], 'freeze-dependents'))
      .expect([], 'kept as long as it is');
    fitted()
      .do(deleteFeatures([holesOf('front')], 'delete-dependents'))
      .expect([unpaired(FAR, 'back')], 'back as it was drawn');
  });
});
