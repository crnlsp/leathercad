import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';

import { quantise } from '@leathercad/core';
import {
  addFoldAllowance,
  addFoldLine,
  addHoleRow,
  addMarkingLine,
  mirrorAcrossFold,
  setFoldNesting,
  setPartThickness,
  translateFeatures,
} from '@leathercad/document';
import { evaluate, type PartId, type Project } from '@leathercad/domain';
import { PathOps, type Vec2 } from '@leathercad/geometry';
import { describe, expect, it } from 'vitest';

import {
  accept,
  at,
  drawRectangle,
  holesOf,
  movePiece,
  punchHardware,
  punchHoles,
  resize,
  setInset,
  stitchAllRound,
  stitchOf,
  unaccept,
} from '../harness/actions.js';
import { Bench } from '../harness/bench.js';
import { checkMatrixClaims } from '../harness/coverage.js';
import type { Expected } from '../harness/expectDiagnostics.js';

/**
 * What a punched hole cuts into (R, 9.23a): the hardware audit's silent cases,
 * on its own flap — 100 × 60 mm, stitched 3 mm in. The bottom run is 94 mm in
 * 24 gaps, so a stitch hole is at x = 50 and the next 94/24 mm along.
 */

checkMatrixClaims();

const flap = () => new Bench().do(drawRectangle('flap', { x: 0, y: 0, width: 100, height: 60 }));
const stitched = () => flap().do(stitchAllRound('flap', 3), punchHoles('flap'));
const straight = (from: Vec2, to: Vec2) =>
  ({ kind: 'path', path: PathOps.polyline([from, to], false) }) as const;
const folded = () =>
  flap().do(addFoldLine('flap' as PartId, 'fold', straight(at(50, 0), at(50, 60))));

/** Where the flap's upright fold is, on the piece as it is cut. */
const creaseOf = (project: Project): number => {
  const entry = evaluate(project)
    .parts.flatMap((part) => part.features)
    .find(({ feature }) => feature.id === 'fold');
  if (entry?.ok !== true) throw new Error('the fold did not resolve');
  return PathOps.start(entry.path)!.x;
};

const overStitching = (on: string, holes: number, other = holesOf('flap')): Expected => ({
  code: 'HARDWARE_OVER_STITCHING',
  severity: 'warning',
  on,
  related: [other],
  facts: { stitchingId: other, holes },
});
const onFold = (on: string, centre: Vec2): Expected => ({
  code: 'HARDWARE_ON_FOLD',
  severity: 'warning',
  on,
  related: ['fold'],
  facts: { foldId: 'fold' },
  location: { points: [centre] },
});
const meets = (on: string, other: string): Expected => ({
  code: 'HARDWARE_HOLES_MEET',
  severity: 'warning',
  on,
  related: [other],
  facts: { otherId: other },
  location: { points: 1 },
});

describe('R — what a punched hole hits', () => {
  it('SF-R1 · a rivet through the stitching says which stitch it cuts away, one between two that it cuts the thread, and undo clears it', () => {
    stitched()
      .expect([], 'before')
      .do(punchHardware('flap', 'rivet', at(50, 3.6), 4))
      .expect(
        [{ ...overStitching('rivet', 1), location: { points: [at(50, 3)] } }],
        'over a stitch hole',
      )
      .undo()
      .expect([], 'after undo')
      .do(punchHardware('flap', 'small', at(50 + 94 / 48, 3), 1.5))
      .expect([overStitching('small', 0, stitchOf('flap'))], 'between two stitches')
      .do(translateFeatures(['small'], at(0, 9)))
      .expect([], 'moved into the middle');
  });

  it('SF-R2 · a rivet on a fold is said, and one that only touches it is not', () => {
    folded()
      .do(punchHardware('flap', 'rivet', at(50, 30), 4))
      .expect([onFold('rivet', at(50, 30))], 'on the fold')
      .do(translateFeatures(['rivet'], at(2, 0)))
      .expect([], 'touching it');
  });

  it('SF-R3 · a rivet is read against the crease where the fold’s allowance puts it, not where the fold was drawn', () => {
    // Drawn at x = 50; the crease is half the allowance from there, more than
    // the rivet's 1 mm radius. Drawn past the fold, it is said to be left
    // behind (DR9) wherever it is.
    const behind: Expected = { code: 'DRAWN_BEYOND_FOLD', severity: 'warning', on: 'rivet' };
    const bench = folded().do(
      setPartThickness('flap' as PartId, 1.2),
      drawRectangle('lining', { x: 0, y: 100, width: 100, height: 60 }),
      setPartThickness('lining' as PartId, 1),
      setFoldNesting('fold', { layer: 'outer', otherPartId: 'lining' as PartId, betweenMm: 0 }),
      addFoldAllowance('fold'),
      punchHardware('flap', 'rivet', at(50, 30), 2),
    );
    const crease = quantise(creaseOf(bench.project));
    expect(Math.abs(crease - 50)).toBeGreaterThan(1);
    bench
      .expect([behind], 'where the fold was drawn')
      .do(translateFeatures(['rivet'], at(crease - 50, 0)))
      .expect([behind, onFold('rivet', at(crease, 30))], 'on the crease');
  });

  it('SF-R4 · two rivets in one place, or 1 mm apart, are said once; touching, they are two holes', () => {
    flap()
      .do(punchHardware('flap', 'first', at(40, 30), 4))
      .expect([], 'one')
      .do(punchHardware('flap', 'second', at(40, 30), 4))
      .expect([meets('second', 'first')], 'a double click')
      .do(translateFeatures(['second'], at(1, 0)))
      .expect([meets('second', 'first')], '1 mm apart')
      .do(translateFeatures(['second'], at(3, 0)))
      .expect([], 'touching');
  });

  it('SF-R5 · a rivet on a belt’s row of holes meets it, and the row’s own holes are not each other’s', () => {
    flap()
      .do(
        addMarkingLine('flap' as PartId, 'line', straight(at(20, 30), at(70, 30))),
        addHoleRow('flap' as PartId, 'row', 'line'),
      )
      .expect([], 'the row alone')
      .do(punchHardware('flap', 'rivet', at(46, 31), 4))
      .expect([meets('rivet', 'row')], 'a rivet on its middle hole');
  });

  it('SF-R6 · a rivet nearer a fold than its radius meets its own counterpart across it', () => {
    folded()
      .do(
        punchHardware('flap', 'rivet', at(49, 30), 4),
        mirrorAcrossFold(['rivet'], ['rivet-2'], 'fold'),
      )
      .expect([
        onFold('rivet', at(49, 30)),
        onFold('rivet-2', at(51, 30)),
        meets('rivet-2', 'rivet'),
      ]);
  });

  it('SF-R7 · each can be accepted, stays so through what does not touch it and a save, and is said again when it changes', () => {
    const quiet = (expected: Expected): Expected => ({ ...expected, accepted: true });
    const sewn = overStitching('sewn', 1);
    const fold = onFold('folded', at(80, 30));
    const pair = meets('second', 'first');
    const bench = stitched()
      .do(
        addFoldLine('flap' as PartId, 'fold', straight(at(80, 0), at(80, 60))),
        punchHardware('flap', 'sewn', at(50, 3.6), 4),
        punchHardware('flap', 'folded', at(80, 30), 4),
        punchHardware('flap', 'first', at(30, 30), 4),
        punchHardware('flap', 'second', at(30, 30), 4),
      )
      .expect([sewn, fold, pair], 'said')
      .do(
        accept('HARDWARE_OVER_STITCHING', 'sewn'),
        accept('HARDWARE_ON_FOLD', 'folded'),
        accept('HARDWARE_HOLES_MEET', 'second'),
      )
      .expect([quiet(sewn), quiet(fold), quiet(pair)], 'accepted')
      .do(punchHardware('flap', 'other', at(60, 45), 4))
      .expect([quiet(sewn), quiet(fold), quiet(pair)], 'with another rivet');
    bench.saveAndReopen().expect([quiet(sewn), quiet(fold), quiet(pair)], 'saved and opened');

    bench
      .do(translateFeatures(['folded'], at(0, 5)))
      .expect([quiet(sewn), onFold('folded', at(80, 35)), quiet(pair)], 'one moved along the fold')
      .do(setInset('flap', 3.5))
      .expect([sewn, onFold('folded', at(80, 35)), quiet(pair)], 'the stitching moved in')
      .do(unaccept('HARDWARE_HOLES_MEET', 'second'))
      .expect([sewn, onFold('folded', at(80, 35)), pair], 'and un-accepted');
  });

  it('SF-R8 · moving the whole piece, or widening one whose edges it does not follow, keeps an acceptance', () => {
    const quiet = (centre: Vec2) => [{ ...onFold('rivet', centre), accepted: true } as const];
    flap()
      .do(
        addFoldLine('flap' as PartId, 'fold', straight(at(30, 0), at(30, 60))),
        punchHardware('flap', 'rivet', at(30, 30), 4),
        accept('HARDWARE_ON_FOLD', 'rivet'),
      )
      .do(resize('flap', { width: 140 }))
      .expect(quiet(at(30, 30)), 'widened')
      .do(movePiece('flap', at(12, -7)))
      .expect(quiet(at(42, 23)), 'moved');
  });

  it('SF-R9 · a piece with nothing to hit says nothing of its rivet', () => {
    flap()
      .do(punchHardware('flap', 'rivet', at(50, 30), 4))
      .expect([]);
  });
});

const PROJECTS = readdirSync(resolve(import.meta.dirname, '../../../../fixtures/projects'))
  .filter((name) => name.endsWith('.lcp'))
  .map((name) => name.replace(/\.lcp$/, ''));

describe('R — the projects the app ships and is tested with', () => {
  it('finds them', () => {
    expect(PROJECTS.length).toBeGreaterThanOrEqual(20);
  });

  it.each(PROJECTS)('SF-R10 · %s has no hole that hits anything', (name) => {
    const said = Bench.open(name).diagnostics.map((d) => d.problem.code);
    expect(said.filter((code) => code.startsWith('HARDWARE_'))).toEqual([]);
  });
});
