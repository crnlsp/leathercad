import {
  addFoldAllowance,
  addFoldLine,
  mirrorAcrossFold,
  removeFoldAllowance,
  setFoldNesting,
  setPartThickness,
} from '@leathercad/document';
import {
  evaluate,
  foldAllowance,
  seamVerdict,
  type PartId,
  type Project,
} from '@leathercad/domain';
import { PathOps, type Rect } from '@leathercad/geometry';
import { describe, expect, it } from 'vitest';

import {
  accept,
  at,
  drawRectangle,
  drawStitching,
  holesOf,
  outlineOf,
  punchHardware,
  punchHoles,
  sew,
  stitchAllRound,
  stitchOf,
} from '../harness/actions.js';
import { Bench, type Action } from '../harness/bench.js';
import { checkMatrixClaims } from '../harness/coverage.js';
import type { Expected } from '../harness/expectDiagnostics.js';

/**
 * A shell folded round a lining (N), both drawn 200 × 95 with the fold in the
 * middle, 1.2 mm and 0.8 mm leather. The shell's allowance is whatever its fold
 * reads: no scenario states the number, so a corrected formula changes none.
 */

checkMatrixClaims();

const PIECES = { shell: 0, lining: 200 } as const;
type Piece = keyof typeof PIECES;
const foldOf = (piece: Piece) => `${piece}-fold`;

const folded = (piece: Piece, thicknessMm: number): Action[] => [
  drawRectangle(piece, { x: 0, y: PIECES[piece], width: 200, height: 95 }),
  addFoldLine(piece as PartId, foldOf(piece), {
    kind: 'path',
    path: PathOps.polyline([at(100, PIECES[piece]), at(100, PIECES[piece] + 95)], false),
  }),
  setPartThickness(piece as PartId, thicknessMm),
];

const wallet = (...actions: Action[]) =>
  new Bench().do(
    ...folded('shell', 1.2),
    ...folded('lining', 0.8),
    setFoldNesting(foldOf('shell'), {
      layer: 'outer',
      otherPartId: 'lining' as PartId,
      betweenMm: 0,
    }),
    ...actions,
  );

/** One half stitched, from 10 mm short of the fold round to 3 mm under the top, and mirrored. */
const halfSeams = (piece: Piece): Action[] => {
  const y = PIECES[piece];
  return [
    drawStitching(piece, [at(90, y + 3), at(3, y + 3), at(3, y + 92)]),
    punchHoles(piece),
    mirrorAcrossFold(
      [stitchOf(piece), holesOf(piece)],
      [`${stitchOf(piece)}-2`, `${holesOf(piece)}-2`],
      foldOf(piece),
    ),
  ];
};

const boxOf = (project: Project, id: string): Rect => {
  const entry = evaluate(project)
    .parts.flatMap((part) => part.features)
    .find((each) => each.feature.id === id);
  if (entry?.ok !== true) throw new Error(`${id} did not resolve`);
  return PathOps.bbox(entry.path)!;
};
const allowanceOf = (project: Project): number => {
  const reading = foldAllowance(project, foldOf('shell'));
  if (reading?.kind !== 'reading') throw new Error('no reading');
  return reading.allowanceMm;
};

const ALL_ALONG = { kind: 'between', fromAnchor: 'start', toAnchor: 'end' } as const;
const add = addFoldAllowance(foldOf('shell'));

describe('N — a fold’s allowance on the outer piece', () => {
  it('SF-N1 · seams stopped either side of the fold still pair hole for hole, half the allowance further out', () => {
    const seams = ['', '-2'].map((half) =>
      sew({
        id: `seam${half}`,
        a: { holeSetId: `${holesOf('shell')}${half}`, stretch: ALL_ALONG },
        b: { holeSetId: `${holesOf('lining')}${half}`, stretch: ALL_ALONG },
      }),
    );
    const bench = wallet(...halfSeams('shell'), ...halfSeams('lining'), ...seams)
      .expect([], 'as drawn')
      .do(add)
      .expect([], 'with the allowance');
    const { project } = bench;
    for (const seam of project.seams!) {
      const verdict = seamVerdict(project, seam);
      if (!verdict.ok) throw new Error('not walked');
      expect(verdict.countA).toBe(verdict.countB);
      expect(verdict.driftMm).toBeCloseTo(0, 9);
    }
    // From the crease to each half's stitching: 10 mm in the lining.
    const crease = boxOf(project, foldOf('shell')).minX;
    const half = allowanceOf(project) / 2;
    expect(crease - boxOf(project, stitchOf('shell')).maxX).toBeCloseTo(10 + half, 9);
    expect(boxOf(project, `${stitchOf('shell')}-2`).minX - crease).toBeCloseTo(10 + half, 9);
    // And as far from the end of the piece on both halves.
    expect(
      boxOf(project, outlineOf('shell')).maxX - boxOf(project, `${stitchOf('shell')}-2`).maxX,
    ).toBeCloseTo(3, 9);
  });

  it('SF-N2 · a rivet drawn on the half that moves is said to be left behind, and only while it is', () => {
    const behind: Expected = {
      code: 'DRAWN_BEYOND_FOLD',
      severity: 'warning',
      on: 'rivet',
      facts: { foldId: foldOf('shell') },
      location: 'path',
    };
    wallet(punchHardware('shell', 'other', at(40, 50), 5))
      .expect([], 'before there is an allowance')
      .do(add)
      .expect([], 'with a rivet on the half that stays')
      .do(punchHardware('shell', 'rivet', at(170, 50), 5))
      .expect([behind], 'with one on the half that moves')
      .do(removeFoldAllowance(foldOf('shell')))
      .expect([], 'with the allowance taken off')
      .undo()
      .expect([behind], 'after undo');
  });

  it('SF-N3 · accepted, it is said again when the leather, and so the allowance, changes', () => {
    const behind: Expected = { code: 'DRAWN_BEYOND_FOLD', severity: 'warning', on: 'rivet' };
    wallet(add)
      .expect([])
      .do(punchHardware('shell', 'rivet', at(170, 50), 5))
      .do(accept('DRAWN_BEYOND_FOLD', 'rivet'))
      .expect([{ ...behind, accepted: true }], 'accepted')
      .do(setPartThickness('lining' as PartId, 2))
      .expect([behind], 'with a thicker lining');
  });

  it('SF-N4 · stitching that runs across the fold no longer pairs with the shorter piece, and says so', () => {
    // 194 mm along the lining and an allowance more along the shell: one gap more.
    const across = { kind: 'between', fromAnchor: 3, toAnchor: 0 } as const;
    const mismatch: Expected = {
      code: 'SEAM_HOLE_COUNT_MISMATCH',
      severity: 'error',
      on: holesOf('shell'),
      related: [holesOf('lining')],
    };
    wallet(
      stitchAllRound('shell', 3),
      punchHoles('shell'),
      stitchAllRound('lining', 3),
      punchHoles('lining'),
      sew({
        id: 'bottom',
        a: { holeSetId: holesOf('shell'), stretch: across },
        b: { holeSetId: holesOf('lining'), stretch: across },
      }),
    )
      .expect([], 'as drawn')
      .do(add)
      .expect([mismatch], 'with the allowance')
      .undo()
      .expect([], 'after undo');
  });
});
