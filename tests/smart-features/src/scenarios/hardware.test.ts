import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';

import { quantise } from '@leathercad/core';
import {
  addCutOut,
  addFoldAllowance,
  addFoldLine,
  addHoleRow,
  addMarkingLine,
  deleteFeatures,
  mirrorAcrossFold,
  rectShape,
  setFoldNesting,
  setPartThickness,
  translateFeatures,
  setFoldHardware,
} from '@leathercad/document';
import { evaluate, problemKey, type PartId, type Project } from '@leathercad/domain';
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
  sayHardware,
  sayRing,
  setInset,
  snapFromTheRight,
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

type By = 'hole' | 'cap';
const overStitching = (
  on: string,
  holes: number,
  other = holesOf('flap'),
  by: By = 'hole',
): Expected => ({
  code: 'HARDWARE_OVER_STITCHING',
  severity: 'warning',
  on,
  related: [other],
  facts: { by, stitchingId: other, holes },
});
const onFold = (on: string, centre: Vec2, by: By = 'hole'): Expected => ({
  code: 'HARDWARE_ON_FOLD',
  severity: 'warning',
  on,
  related: ['fold'],
  facts: { by, foldId: 'fold' },
  location: { points: [centre] },
});
const meets = (on: string, other: string, by: By = 'hole'): Expected => ({
  code: 'HARDWARE_HOLES_MEET',
  severity: 'warning',
  on,
  related: [other],
  facts: { by, otherId: other },
  location: { points: 1 },
});
const overhangs = (on: string, overhangMm: number, centre: Vec2): Expected => ({
  code: 'HARDWARE_OVERHANGS',
  severity: 'warning',
  on,
  related: [],
  facts: { overhangMm },
  location: { points: [centre] },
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

describe('R — what a cap hits (9.23b)', () => {
  it('SF-R11 · a snap whose hole passes hangs over the edge once its width is said, until it is moved in, or is off the leather itself', () => {
    // The audit's (H4): 7.15 mm to its cap's rim, 3.6 mm to the edge.
    flap()
      .do(punchHardware('flap', 'snap', at(50, 3.6), 4))
      .expect([], 'the hole alone')
      .do(sayHardware('snap', 14.3))
      .expect([overhangs('snap', 3.55, at(50, 3.6))], 'a Line 24 snap')
      .undo()
      .expect([], 'after undo')
      .redo()
      .do(translateFeatures(['snap'], at(0, 3.55)))
      .expect([], 'level with the edge')
      .do(translateFeatures(['snap'], at(0, -6.15)))
      .expect([{ code: 'OUTSIDE_PART', severity: 'error', on: 'snap' }], 'its hole over the edge');
  });

  it('SF-R12 · a cap over the stitching, a fold or another hole says cap, and the hole there itself says hole', () => {
    // 14.3 mm across at y = 8, over the stitches at y = 3 within
    // √(7.15² − 5²) = 5.11 mm of x = 50: three, 94/24 mm apart.
    const inTheMiddle = at(50, 30);
    stitched()
      .do(punchHardware('flap', 'snap', at(50, 8), 4), sayHardware('snap', 14.3))
      .expect([overStitching('snap', 3, holesOf('flap'), 'cap')], 'its cap on the stitching')
      .do(translateFeatures(['snap'], at(0, -4.4)))
      .expect(
        [overStitching('snap', 1), overhangs('snap', 3.55, at(50, 3.6))],
        'its hole on the stitching',
      )
      .do(translateFeatures(['snap'], at(0, 26.4)))
      .expect([], 'in the middle')
      .do(addFoldLine('flap' as PartId, 'fold', straight(at(55, 0), at(55, 60))))
      .expect([onFold('snap', inTheMiddle, 'cap')], 'a fold 5 mm away')
      .do(punchHardware('flap', 'rivet', at(42, 30), 4))
      .expect(
        [onFold('snap', inTheMiddle, 'cap'), meets('rivet', 'snap', 'cap')],
        'a rivet 8 mm away',
      );
  });

  it('SF-R13 · a pair across a fold hangs over by the original’s cap, and stops with it', () => {
    folded()
      .do(
        punchHardware('flap', 'snap', at(44, 3.6), 4),
        mirrorAcrossFold(['snap'], ['snap-2'], 'fold'),
      )
      .expect([], 'no hardware said')
      .do(sayHardware('snap', 14.3))
      .expect(
        [
          overhangs('snap', 3.55, at(44, 3.6)),
          overhangs('snap-2', 3.55, at(56, 3.6)),
          onFold('snap', at(44, 3.6), 'cap'),
          onFold('snap-2', at(56, 3.6), 'cap'),
          meets('snap-2', 'snap', 'cap'),
        ],
        'a Line 24 snap',
      )
      .do(sayHardware('snap', 7, 'Rivet 7 mm'))
      .expect([], 'a rivet 7 mm across');
  });

  it('SF-R14 · a cap’s warning can be accepted, stays so through another name and a save, and is said again at another width', () => {
    const over = overhangs('snap', 3.55, at(50, 3.6));
    const quiet = { ...over, accepted: true } as const;
    const bench = flap()
      .do(punchHardware('flap', 'snap', at(50, 3.6), 4), sayHardware('snap', 14.3))
      .expect([over], 'said')
      .do(accept('HARDWARE_OVERHANGS', 'snap'))
      .expect([quiet], 'accepted')
      .do(sayHardware('snap', 14.3, 'Brass snap'))
      .expect([quiet], 'called something else');
    bench.saveAndReopen().expect([quiet], 'saved and opened');
    bench
      .do(sayHardware('snap', 15, 'Brass snap'))
      .expect([overhangs('snap', 3.9, at(50, 3.6))], 'a wider one')
      .do(sayHardware('snap', 6, 'Rivet 6 mm'))
      .expect([], 'one that fits');
  });

  it('SF-R17 · the cap of a snap placed from an edge is judged where the edge puts it, as the outline alone is typed another width', () => {
    // 40 mm in from the right, half way up, and a cap 7.15 mm to its rim. The
    // fold is not down the middle, so it stays where it is.
    const bench = flap()
      .do(
        addFoldLine('flap' as PartId, 'fold', straight(at(48, 0), at(48, 60))),
        snapFromTheRight('flap', 'snap', 40),
        sayHardware('snap', 14.3),
      )
      .expect([], '12 mm from the fold')
      .do(resize('flap', { width: 93 }))
      .expect([onFold('snap', at(53, 30), 'cap')], 'its cap over the fold');
    bench.saveAndReopen().expect([onFold('snap', at(53, 30), 'cap')], 'saved and opened');
    bench
      .do(accept('HARDWARE_ON_FOLD', 'snap'))
      .expect([{ ...onFold('snap', at(53, 30), 'cap'), accepted: true }], 'accepted')
      .do(movePiece('flap', at(7, -4)))
      .expect([{ ...onFold('snap', at(60, 26), 'cap'), accepted: true }], 'moved with its piece')
      .undo()
      .do(resize('flap', { width: 89 }))
      .expect([onFold('snap', at(49, 30))], 'its hole on the fold')
      .undo(3)
      .expect([], 'after undo');

    // At its edge it hangs over as far wherever the edge goes, and past it is off.
    flap()
      .do(snapFromTheRight('flap', 'snap', 3.6), sayHardware('snap', 14.3))
      .expect([overhangs('snap', 3.55, at(96.4, 30))], 'its cap over the edge')
      .do(resize('flap', { width: 140 }))
      .expect([overhangs('snap', 3.55, at(136.4, 30))], 'and still, on a wider flap')
      .do(punchHardware('flap', 'rivet', at(127, 30), 4))
      .expect([overhangs('snap', 3.55, at(136.4, 30))], 'a rivet 9.4 mm away, clear of the cap')
      .do(resize('flap', { width: 138 }))
      .expect(
        [overhangs('snap', 3.55, at(134.4, 30)), meets('rivet', 'snap', 'cap')],
        'which reaches it once the flap is 2 mm narrower',
      );
  });

  it('SF-R16 · a row with one hole on the stitching says its other holes’ caps too, though that hole was accepted', () => {
    // A 200 × 20 strap sewn 3 mm in, with studs 25 mm apart down its middle: the
    // first on the end stitching, and all of them 7 mm from the sides'.
    // Its ends are 14 mm, four gaps of 3.5 mm, and its sides fifty of 3.88.
    const uneven: Expected = {
      code: 'HOLE_SPACING_UNEVEN',
      severity: 'info',
      on: holesOf('strap'),
    };
    const onEnd = overStitching('row', 1, holesOf('strap'));
    const quiet = { ...onEnd, accepted: true } as const;
    // The first one's cap is over the end of the strap as well, 3.5 mm away.
    const over = (mm: number) => overhangs('row', mm, at(3.5, 10));
    // Five of the seven others are over a stitch each side, and two between them.
    const said = [uneven, quiet, over(3.65), overStitching('row', 10, holesOf('strap'), 'cap')];
    const bench = new Bench()
      .do(
        drawRectangle('strap', { x: 0, y: 0, width: 200, height: 20 }),
        stitchAllRound('strap', 3),
        punchHoles('strap'),
        addMarkingLine('strap' as PartId, 'line', straight(at(3.5, 10), at(178.5, 10))),
        addHoleRow('strap' as PartId, 'row', 'line'),
      )
      .expect([uneven, onEnd], 'no hardware said')
      .do(accept('HARDWARE_OVER_STITCHING', 'row'))
      .do(sayHardware('row', 13.9, 'Stud'))
      .expect([uneven, quiet, over(3.45)], 'a stud that clears the sides')
      .do(sayHardware('row', 14.3))
      .expect(said, 'a Line 24 snap');
    bench.saveAndReopen().expect(said, 'saved and opened');
    bench
      .do(sayHardware('row', 13.9, 'Stud'))
      .expect([uneven, quiet, over(3.45)], 'the stud again');
  });
});

describe('R — what a fold goes round (9.39)', () => {
  /** A 100 × 24 strap lying along the board, and folds square across it. */
  const strap = () =>
    new Bench().do(drawRectangle('strap', { x: 0, y: 0, width: 100, height: 24 }));
  const across = (id: string, x: number, from = 0, to = 24) =>
    addFoldLine('strap' as PartId, id, straight(at(x, from), at(x, to)));
  const tooWide = (on: string, widthMm: number, insideMm: number): Expected => ({
    code: 'STRAP_TOO_WIDE',
    severity: 'warning',
    on,
    facts: { hardwareName: 'D-ring', widthMm, insideMm },
    location: 'path',
  });

  it('SF-R18 · the bag’s 24 mm tab goes through a 25 mm ring, and is said of a 20 mm one', () => {
    const bench = Bench.open('bag')
      .expect([], 'as it ships, in 25 mm D-rings')
      .do(sayRing('tab-fold', 24))
      .expect([], 'level')
      .do(sayRing('tab-fold', 20))
      .expect([tooWide('tab-fold', 24, 20)], 'a 20 mm ring');
    bench.saveAndReopen().expect([tooWide('tab-fold', 24, 20)], 'saved and opened');
    bench.undo().expect([], 'the ring before it');
    bench.do(setFoldHardware('tab-fold', undefined)).expect([], 'no ring said');
  });

  it('SF-R19 · the leather is read where it folds, not along the line drawn', () => {
    // The line is 34 mm long, 5 mm past the strap at either side.
    const past: Expected = { code: 'OUTSIDE_PART', severity: 'warning', on: 'fold' };
    strap()
      .do(across('fold', 40, -5, 29), sayRing('fold', 25))
      .expect([past], 'the strap is 24 wide')
      .do(resize('strap', { height: 26 }))
      .expect([past, tooWide('fold', 26, 25)], 'a wider strap')
      .do(resize('strap', { height: 24 }), movePiece('strap', at(7, 300)))
      .expect([past], 'as it was, elsewhere')
      .do(sayRing('fold', 20), translateFeatures(['fold'], at(80, 0)))
      .expect([past], 'off the leather there is no width to judge');
  });

  it('SF-R20 · a strap mirrored across a fold needs a ring at each end, and both follow the one', () => {
    strap()
      .do(across('middle', 50), across('fold', 20), sayRing('fold', 25))
      .do(mirrorAcrossFold(['fold'], ['copy'], 'middle'))
      .expect([], 'both ends go through')
      .do(sayRing('fold', 20))
      .expect([tooWide('fold', 24, 20), tooWide('copy', 24, 20)], 'neither does')
      .undo()
      .expect([], 'one undo step');
  });

  it('SF-R21 · a strap creased either side of its buckle’s slot is one strap', () => {
    // As the watch strap's: the slot is 4 mm wide, 10 mm in from either side.
    const both = { ...tooWide('lower', 24, 20), related: ['upper'] };
    strap()
      .do(
        addCutOut('strap' as PartId, 'slot', {
          kind: 'shape',
          shape: rectShape(at(15, 10), 10, 4),
        }),
        across('lower', 20, 0, 10),
        across('upper', 20, 14, 24),
        sayRing('lower', 20),
      )
      .expect([both], 'the whole strap, said once')
      .do(deleteFeatures(['upper'], 'delete-dependents'))
      .expect([], 'only the strip below the slot is folded')
      .undo()
      .expect([both], 'both again');
  });

  it('SF-R22 · accepted, it is said again for another width of ring or strap, not another wire', () => {
    const quiet = { ...tooWide('fold', 24, 20), accepted: true } as const;
    const bench = strap()
      .do(across('fold', 40), sayRing('fold', 20))
      .do(accept('STRAP_TOO_WIDE', 'fold'))
      .expect([quiet], 'the maker means it');
    bench.saveAndReopen().expect([quiet], 'saved and opened');
    bench
      .do(sayRing('fold', 20, 'D-ring', 3), movePiece('strap', at(0, 200)))
      .expect([quiet], 'a thinner wire, elsewhere on the board')
      .do(sayRing('fold', 18))
      .expect([tooWide('fold', 24, 18)], 'a narrower ring')
      .undo()
      .expect([quiet], 'the ring it was')
      .do(resize('strap', { height: 26 }))
      .expect([tooWide('fold', 26, 20)], 'a wider strap');
  });
});

const PROJECTS = readdirSync(resolve(import.meta.dirname, '../../../../fixtures/projects'))
  .filter((name) => name.endsWith('.lcp'))
  .map((name) => name.replace(/\.lcp$/, ''));

describe('R — the projects the app ships and is tested with', () => {
  it('finds them', () => {
    expect(PROJECTS.length).toBeGreaterThanOrEqual(20);
  });

  it.each(PROJECTS)('SF-R10 · %s has no hole that hits anything, nor a strap too wide', (name) => {
    const said = Bench.open(name).diagnostics.map((d) => d.problem.code);
    expect(said.filter((code) => /^(HARDWARE|STRAP)_/.test(code))).toEqual([]);
  });

  /** The widest of each kind in the hardware audit's §3; what is only a hole has none. */
  const WIDEST: Readonly<Record<string, number>> = {
    rivet: 13,
    snap: 15,
    stud: 15,
    screw: 11,
    eyelet: 13.8,
  };

  it('SF-R15 · their hardware, at the widest it is sold, hits nothing and hangs over nothing', () => {
    let capped = 0;
    for (const name of PROJECTS) {
      const bench = Bench.open(name);
      const before = bench.diagnostics.map((d) => problemKey(d.problem));
      for (const feature of bench.project.parts.flatMap((part) => part.features)) {
        // A counterpart has its original's.
        const { source } = feature;
        if (feature.kind !== 'hardware-hole') continue;
        if (source.kind === 'derived' && source.op.type === 'mirror') continue;
        const widthMm = WIDEST[feature.hardwareType];
        if (widthMm === undefined) continue;
        bench.do(sayHardware(feature.id, widthMm));
        capped++;
      }
      expect(
        bench.diagnostics.map((d) => problemKey(d.problem)),
        name,
      ).toEqual(before);
    }
    // The bag's stud and its flap's hole, the belt's two screws and the key fob's rivet.
    expect(capped).toBe(5);
  });
});
