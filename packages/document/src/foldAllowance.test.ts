import { EPS_LENGTH, approxEq } from '@leathercad/core';
import {
  diagnose,
  evaluate,
  findFeature,
  foldAllowance,
  graphProblems,
  isOpened,
  projectAsDrawn,
  type Feature,
  type FeatureId,
  type Part,
  type PartId,
  type Project,
} from '@leathercad/domain';
import { MatOps, PathOps, type Rect, type Vec2 } from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  addCutOut,
  addDrawnStitchLine,
  addFeature,
  addFoldLine,
  addMeasurement,
  addPart,
  addStitchHoles,
  addStitchLine,
  deleteFeatures,
  deletePart,
  duplicatePart,
  emptyDocument,
  flipFeatures,
  mirrorAcrossFold,
  mirrorFeatures,
  pathPart,
  planDelete,
  rectShape,
  rectanglePart,
  scaleFeatures,
  scaleRefusal,
  setFeatureLocked,
  setFoldNesting,
  setPartThickness,
  setShape,
  transformFeatures,
  translateFeatures,
} from './commands.js';
import type { Command, Document } from './document.js';
import {
  addFoldAllowance,
  addFoldAllowanceRefusal,
  removeFoldAllowance,
  removeFoldAllowanceRefusal,
} from './foldAllowance.js';
import { editPathPoint, pathPointRefusal } from './pathPoints.js';
import { copyPieces, pastePieces } from './pieces.js';
import { DocumentStore } from './store.js';
import { place, snapAt } from '../test/edges.js';
import { pathOf, run } from '../test/reading.js';

/**
 * A fold's allowance as a maker adds it, takes it off and deletes around it
 * (9.1b). What it does to an outline is `packages/domain`'s to prove
 * (foldOpening.test.ts); this is the drawing it leaves behind.
 */

const SHELL = 'shell' as PartId;
const LINING = 'lining' as PartId;
const FOLD = 'fold' as FeatureId;
const CUT = 'shell-cut' as FeatureId;

/** The document without a piece, however it went. */
const without = ({ project }: Document, id: PartId): Document => ({
  project: { ...project, parts: project.parts.filter((part) => part.id !== id) },
});

const lineOf = (...points: [number, number][]) => ({
  kind: 'path' as const,
  path: PathOps.polyline(
    points.map(([x, y]) => ({ x, y })),
    false,
  ),
});

const circleAt = (x: number, y: number, radius = 5) => ({
  kind: 'shape' as const,
  shape: { type: 'circle', centre: { x, y }, radius } as const,
});

/** A 200 × 95 shell folded in the middle round a lining, both thicknesses said. */
function wallet({
  shell = rectanglePart(SHELL, CUT, 'Shell', rectShape({ x: 0, y: 0 }, 200, 95)),
  fold = lineOf([100, 0], [100, 95]),
}: { shell?: Part; fold?: ReturnType<typeof lineOf> } = {}): Document {
  return run(
    emptyDocument('doc'),
    addPart(shell),
    addPart(rectanglePart(LINING, 'lining-cut', 'Lining', rectShape({ x: 0, y: 200 }, 200, 95))),
    addFoldLine(SHELL, FOLD, fold),
    setFoldNesting(FOLD, { layer: 'outer', otherPartId: LINING, betweenMm: 0 }),
    setPartThickness(SHELL, 1.2),
    setPartThickness(LINING, 0.8),
  );
}

const stitching = [
  addStitchLine(SHELL, 'stitch', CUT),
  addStitchHoles(SHELL, 'holes', 'stitch'),
] as const;

const allowanceOf = (project: Project): number => {
  const reading = foldAllowance(project, FOLD);
  if (reading?.kind !== 'reading') throw new Error('no reading');
  return reading.allowanceMm;
};

const boxOf = ({ project }: Document, id: FeatureId): Rect => PathOps.bbox(pathOf(project, id))!;
const widthOf = (document: Document, id: FeatureId): number => {
  const box = boxOf(document, id);
  return box.maxX - box.minX;
};
const featureOf = ({ project }: Document, id: FeatureId): Feature | undefined =>
  findFeature(project, id)?.feature;
const sideOf = (document: Document): string | undefined => {
  const cut = featureOf(document, CUT);
  return cut !== undefined && isOpened(cut) ? cut.foldAllowance.side : undefined;
};

describe('adding a fold’s allowance (9.1b)', () => {
  it('makes the outline longer by the reading, in one step that undo takes back whole', () => {
    const store = new DocumentStore(wallet());
    const before = store.getState().document;
    expect(addFoldAllowanceRefusal(before.project, FOLD)).toBeNull();
    store.dispatch(addFoldAllowance(FOLD));
    const after = store.getState().document;
    expect(widthOf(after, CUT)).toBeCloseTo(200 + allowanceOf(after.project), 9);
    expect(store.getState().undoLabel).toEqual({ action: 'add-fold-allowance' });
    store.undo();
    expect(store.getState().document).toBe(before);
    store.redo();
    expect(store.getState().document).toBe(after);
  });

  it('leaves the drawn outline exactly as it was, beside the fold it is opened at', () => {
    const before = wallet();
    const after = run(before, addFoldAllowance(FOLD));
    expect(featureOf(after, CUT)).toEqual({
      ...featureOf(before, CUT),
      foldAllowance: { foldId: FOLD, side: 'right' },
    });
    expect(featureOf(after, CUT)?.source).toBe(featureOf(before, CUT)?.source);
    expect(graphProblems(after.project)).toEqual([]);
  });

  it('is the same drawing again once it is taken off', () => {
    const before = run(wallet(), ...stitching);
    const store = new DocumentStore(run(before, addFoldAllowance(FOLD)));
    store.dispatch(removeFoldAllowance(FOLD));
    expect(store.getState().document.project).toEqual(before.project);
    expect(store.getState().undoLabel).toEqual({ action: 'remove-fold-allowance' });
    // With nothing to take off, nothing is done.
    const { document } = store.getState();
    store.dispatch(removeFoldAllowance(FOLD));
    expect(store.getState().document).toBe(document);
  });

  it('follows the pieces’ thickness from then on', () => {
    const added = run(wallet(), ...stitching, addFoldAllowance(FOLD));
    const thicker = run(added, setPartThickness(LINING, 2));
    expect(allowanceOf(thicker.project)).toBeGreaterThan(allowanceOf(added.project));
    expect(widthOf(thicker, CUT)).toBeCloseTo(200 + allowanceOf(thicker.project), 9);
    expect(widthOf(thicker, 'stitch')).toBeCloseTo(193 + allowanceOf(thicker.project), 9);
  });

  it('moves the right half out, or the top of a level fold, whichever way it was drawn', () => {
    const upright: [number, number][] = [
      [100, 0],
      [100, 95],
    ];
    const level: [number, number][] = [
      [0, 50],
      [200, 50],
    ];
    const sides = [upright, [...upright].reverse(), level, [...level].reverse()].map((points) => {
      const document = run(wallet({ fold: lineOf(...points) }), addFoldAllowance(FOLD));
      const { minX, minY } = boxOf(document, CUT);
      // The left and the bottom edges stay where they were drawn.
      expect([minX, minY]).toEqual([0, 0]);
      return sideOf(document);
    });
    expect(sides).toEqual(['right', 'left', 'left', 'right']);
  });

  it('moves the other half where something is drawn on the first, so nothing is left behind', () => {
    const slot = (id: string, x: number) => addCutOut(SHELL, id, circleAt(x, 40));
    const document = run(wallet(), slot('slot', 150), addFoldAllowance(FOLD));
    expect(sideOf(document)).toBe('left');
    expect(diagnose(document.project).map((d) => d.problem.code)).toEqual([]);

    // Drawn on both halves, there is no such side: refused by name.
    const both = run(wallet(), slot('slot', 150), slot('slot-2', 50));
    expect(addFoldAllowanceRefusal(both.project, FOLD)).toMatchObject({
      code: 'FOLD_ALLOWANCE_REFUSED',
      facts: { featureName: 'Fold (valley)', why: 'drawn-beyond' },
    });
    expect(run(both, addFoldAllowance(FOLD))).toBe(both);
  });
});

/**
 * Evaluation keeps what it built, and the allowance is read from features other
 * than the outline it opens and from other pieces: the outline is the same
 * object through every edit here. A kept answer has to give way to each one.
 */
describe('an answer kept from before an edit', () => {
  const OTHER = 'other' as PartId;
  const project = run(
    wallet(),
    addPart(rectanglePart(OTHER, 'other-cut', 'Other', rectShape({ x: 0, y: 400 }, 200, 95))),
    setPartThickness(OTHER, 1.7),
    ...stitching,
    addCutOut(SHELL, 'slot', circleAt(40, 40)),
    addDrawnStitchLine(SHELL, 'half', lineOf([90, 10], [10, 10], [10, 85])),
    addStitchHoles(SHELL, 'half-holes', 'half'),
    mirrorAcrossFold(['slot', 'half', 'half-holes'], ['slot-2', 'half-2', 'half-holes-2'], FOLD),
    mirrorFeatures(
      [CUT, FOLD, 'stitch', 'holes'],
      ['cut-3', 'fold-3', 'stitch-3', 'holes-3'],
      { origin: { x: 260, y: 0 }, angleRad: Math.PI / 2 },
      ['mirrored' as PartId],
    ),
    addFoldAllowance(FOLD),
  );
  const nested = (otherPartId: PartId, betweenMm: number) =>
    setFoldNesting(FOLD, { layer: 'outer', otherPartId, betweenMm });
  const partnerThickness = setPartThickness(LINING, 2.4);

  /** Each feature's outcome and geometry, and every problem listed: what a maker sees. */
  const seen = (of: Project) =>
    JSON.stringify([
      evaluate(of).parts.map((part) =>
        part.features.map((entry) =>
          entry.ok
            ? [entry.feature.id, entry.path, entry.anchors, entry.holes, entry.opened]
            : [entry.feature.id, entry.problem],
        ),
      ),
      diagnose(of),
    ]);
  /** The same project in objects never seen before, so nothing kept can answer for it. */
  const afresh = (of: Project): Project => JSON.parse(JSON.stringify(of)) as Project;

  it.each([
    ['this piece’s thickness', setPartThickness(SHELL, 2)],
    ['the other piece’s thickness', partnerThickness],
    ['Between', nested(LINING, 3)],
    ['which piece it folds with', nested(OTHER, 0)],
  ])('gives way to %s alone', (_what, edit) => {
    const before = seen(project.project);
    const after = run(project, edit);
    expect(featureOf(after, CUT)).toBe(featureOf(project, CUT));
    expect(seen(after.project)).not.toBe(before);
    for (const id of [CUT, 'cut-3']) {
      expect(widthOf(after, id)).toBeCloseTo(200 + allowanceOf(after.project), 6);
    }
    expect(seen(after.project)).toBe(seen(afresh(after.project)));
    // And back: undo's document answers as it did.
    expect(seen(project.project)).toBe(before);
  });

  it('gives way to the other piece going, and to it coming back', () => {
    const before = seen(project.project);
    const gone = without(project, LINING);
    expect(seen(gone.project)).toContain('other-piece-gone');
    expect(seen(gone.project)).toBe(seen(afresh(gone.project)));
    expect(seen(project.project)).toBe(before);
  });

  it('gives way to every edit of a run of them, in any order', () => {
    const mm = (min: number) => fc.integer({ min, max: 400 }).map((n) => n / 100);
    const edit: fc.Arbitrary<Command> = fc.oneof(
      fc
        .tuple(fc.constantFrom(SHELL, LINING, OTHER), mm(50))
        .map(([p, t]) => setPartThickness(p, t)),
      fc.constantFrom(SHELL, LINING).map((p) => setPartThickness(p, null)),
      fc.tuple(fc.constantFrom(LINING, OTHER), mm(0)).map(([p, s]) => nested(p, s)),
      fc.integer({ min: 60, max: 140 }).map((x) => translateFeatures([FOLD], { x: x - 100, y: 0 })),
      fc.constant(setFoldNesting(FOLD, undefined)),
      fc.constant(removeFoldAllowance(FOLD)),
      fc.constant(addFoldAllowance(FOLD)),
    );
    fc.assert(
      fc.property(fc.array(edit, { minLength: 1, maxLength: 6 }), (edits) => {
        let document = project;
        for (const step of edits) {
          document = step.apply(document);
          expect(seen(document.project)).toBe(seen(afresh(document.project)));
        }
      }),
      { numRuns: 60 },
    );
  });
});

describe('what an allowance is refused for', () => {
  const why = (document: Document, foldId: FeatureId = FOLD) => {
    const refusal = addFoldAllowanceRefusal(document.project, foldId);
    expect(run(document, addFoldAllowance(foldId))).toBe(document);
    return refusal?.code === 'FOLD_ALLOWANCE_REFUSED' ? refusal.facts.why : refusal?.code;
  };

  it('names a reading that is not there', () => {
    expect(why(run(wallet(), setFoldNesting(FOLD, undefined)))).toBe('not-said');
    expect(why(run(wallet(), setPartThickness(LINING, null)))).toBe('thickness-not-said');
    expect(why(run(wallet(), deletePart(LINING)))).toBe('other-piece-gone');
    const inner = { layer: 'inner', otherPartId: LINING, betweenMm: 0 } as const;
    expect(why(run(wallet(), setFoldNesting(FOLD, inner)))).toBe('inner-layer');
    expect(why(wallet(), 'nothing')).toBe('FEATURE_MISSING');
    expect(why(wallet(), CUT)).toBe('FEATURE_MISSING');
  });

  it('names a fold or an outline that cannot be parted', () => {
    expect(why(wallet({ fold: lineOf([230, 0], [230, 95]) }))).toBe('not-crossed');
    expect(why(wallet({ fold: lineOf([100, 0], [100, 50], [90, 95]) }))).toBe('fold-bent');
    const round = PathOps.closed([
      {
        kind: 'arc',
        centre: { x: 100, y: 50 },
        radius: 60,
        startAngle: 0,
        sweepAngle: 2 * Math.PI,
      },
    ]);
    expect(why(wallet({ shell: pathPart(SHELL, CUT, 'Shell', round) }))).toBe('curve-crossed');
    expect(why(run(wallet(), deleteFeatures([CUT])))).toBe('no-outline');
    const again = run(wallet(), addFoldAllowance(FOLD));
    expect(addFoldAllowanceRefusal(again.project, FOLD)).toMatchObject({
      facts: { why: 'already', aboutName: 'Fold (valley)' },
    });
  });

  it('is added to the outline a mirrored piece follows, never to the mirror', () => {
    const mirrored = run(
      wallet(),
      mirrorFeatures(
        [CUT, FOLD],
        ['cut-2', 'fold-2'],
        { origin: { x: 210, y: 0 }, angleRad: Math.PI / 2 },
        ['shell-2'],
      ),
    );
    const at = mirrored.project.parts.find((p) => p.features.some((f) => f.id === 'fold-2'))!;
    expect(at.id).not.toBe(SHELL);
    const said = run(
      mirrored,
      setFoldNesting('fold-2', { layer: 'outer', otherPartId: LINING, betweenMm: 0 }),
      setPartThickness(at.id, 1.2),
    );
    expect(why(said, 'fold-2')).toBe('outline-not-drawn');
    // Added to the original, the mirrored piece is longer by it once, and its
    // fold is where its own half leaves off.
    const added = run(said, addFoldAllowance(FOLD));
    expect(widthOf(added, 'cut-2')).toBeCloseTo(widthOf(added, CUT), 9);
    expect(boxOf(added, 'fold-2').minX - boxOf(added, 'cut-2').minX).toBeCloseTo(
      boxOf(added, CUT).maxX - boxOf(added, FOLD).minX,
      6,
    );
  });

  it('names what follows the outline and could not be built from the longer one', () => {
    // A steep edge parted in two has a corner that turns in, and between it and
    // the one that turns out an inset this deep has nowhere to run.
    const wedge = PathOps.polyline(
      [
        { x: 0, y: 0 },
        { x: 200, y: 0 },
        { x: 200, y: 340 },
        { x: 0, y: 40 },
      ],
      true,
    );
    const steep = (insetMm: number) =>
      run(
        wallet({
          shell: pathPart(SHELL, CUT, 'Shell', wedge),
          fold: lineOf([100, 0], [100, 190]),
        }),
        addStitchLine(SHELL, 'stitch', CUT, insetMm),
      );
    expect(addFoldAllowanceRefusal(steep(3).project, FOLD)).toBeNull();
    expect(addFoldAllowanceRefusal(steep(10).project, FOLD)).toMatchObject({
      facts: { why: 'would-break', aboutName: 'Stitch line' },
    });
  });

  it('is refused with its outline or its fold locked, and so is taking it off', () => {
    const added = run(wallet(), addFoldAllowance(FOLD));
    for (const id of [CUT, FOLD]) {
      const before = run(wallet(), setFeatureLocked([id], true));
      expect(why(before)).toBe('FEATURE_LOCKED');
      const after = run(added, setFeatureLocked([id], true));
      expect(removeFoldAllowanceRefusal(after.project, FOLD)?.code).toBe('FEATURE_LOCKED');
      expect(run(after, removeFoldAllowance(FOLD))).toBe(after);
    }
    expect(removeFoldAllowanceRefusal(added.project, FOLD)).toBeNull();
  });
});

describe('an edit to a piece whose outline has an allowance', () => {
  const added = run(wallet(), ...stitching, addFoldAllowance(FOLD));

  it('moves, turns and flips as the piece on the board does', () => {
    const matrices = fc.tuple(
      fc.double({ min: -3, max: 3, noNaN: true }),
      fc.integer({ min: -100, max: 100 }),
      fc.boolean(),
    );
    fc.assert(
      fc.property(matrices, ([angle, dx, mirrored]) => {
        const matrix = MatOps.composeAll(
          mirrored ? MatOps.fromScale(-1, 1) : MatOps.IDENTITY,
          MatOps.fromRotation(angle),
          MatOps.fromTranslation({ x: dx, y: 3 }),
        );
        const ids = added.project.parts[0]!.features.map((f) => f.id);
        const moved = run(added, transformFeatures(ids, matrix));
        for (const id of [CUT, FOLD, 'stitch']) {
          const expected = PathOps.vertices(PathOps.transform(pathOf(added.project, id), matrix));
          const near = (p: Vec2, q: Vec2) => approxEq(Math.hypot(p.x - q.x, p.y - q.y), 0, 1e-6);
          for (const p of PathOps.vertices(pathOf(moved.project, id))) {
            expect(expected.some((q) => near(p, q))).toBe(true);
          }
        }
      }),
    );
  });

  it('flips in place: the longer outline stays on the leather it was on', () => {
    for (const axis of ['horizontal', 'vertical'] as const) {
      const flipped = run(added, flipFeatures([CUT], axis));
      expect(flipped).not.toBe(added);
      const [was, is] = [boxOf(added, CUT), boxOf(flipped, CUT)];
      for (const side of ['minX', 'maxX', 'minY', 'maxY'] as const) {
        expect(is[side]).toBeCloseTo(was[side], 6);
      }
    }
  });

  it('typed a new size, keeps its fold in the middle of the drawn one', () => {
    const wider = run(added, setShape(CUT, rectShape({ x: 0, y: 0 }, 220, 100)));
    const allowanceMm = allowanceOf(wider.project);
    expect(widthOf(wider, CUT)).toBeCloseTo(220 + allowanceMm, 9);
    expect(boxOf(wider, FOLD).minX).toBeCloseTo(110 + allowanceMm / 2, 6);
    expect(boxOf(wider, FOLD).maxY).toBeCloseTo(100, 6);
  });

  it('moves the crease with the fold, and the outline’s length not at all', () => {
    const moved = run(added, translateFeatures([FOLD], { x: 12, y: 0 }));
    expect(widthOf(moved, CUT)).toBeCloseTo(widthOf(added, CUT), 9);
    expect(boxOf(moved, FOLD).minX).toBeCloseTo(boxOf(added, FOLD).minX + 12, 9);
  });

  it('is refused a scale and a point edit, whose places on the board are not the drawing’s', () => {
    const scaling = { pivot: { x: 0, y: 0 }, factors: { x: 1.1, y: 1 } };
    expect(scaleRefusal(added.project, [CUT], scaling)).toMatchObject({
      code: 'FOLD_ALLOWANCE_APPLIED',
      facts: { featureId: CUT },
    });
    expect(run(added, scaleFeatures([CUT], scaling))).toBe(added);

    const drawn = PathOps.polyline(
      [
        { x: 0, y: 0 },
        { x: 200, y: 0 },
        { x: 200, y: 95 },
        { x: 0, y: 95 },
      ],
      true,
    );
    const document = run(
      wallet({ shell: pathPart(SHELL, CUT, 'Shell', drawn) }),
      addFoldAllowance(FOLD),
    );
    for (const featureId of [CUT, FOLD]) {
      const edit = { kind: 'move', featureId, vertex: 1, to: { x: 210, y: 0 } } as const;
      expect(pathPointRefusal(document.project, edit)?.code).toBe('FOLD_ALLOWANCE_APPLIED');
      expect(run(document, editPathPoint(edit))).toBe(document);
    }
    // One that could not be applied is shown as drawn, and is how it is mended.
    const failing = run(document, setFoldNesting(FOLD, undefined));
    const edit = { kind: 'move', featureId: FOLD, vertex: 1, to: { x: 90, y: 95 } } as const;
    expect(pathPointRefusal(failing.project, edit)).toBeNull();
  });
});

describe('copies of a piece whose outline has an allowance', () => {
  const added = run(wallet(), ...stitching, addFoldAllowance(FOLD));
  const ids = ['cut-2', 'fold-2', 'stitch-2', 'holes-2'];

  it('open at their own fold, by the same allowance', () => {
    const duplicated = run(added, duplicatePart(SHELL, 'shell-2', ids));
    const { pieces, frozen, dropped } = copyPieces(added.project, [SHELL]);
    expect([frozen, dropped]).toEqual([[], []]);
    const pasted = run(
      added,
      pastePieces(pieces, { parts: ['shell-2'], features: ids, seams: [] }, null),
    );
    for (const made of [duplicated, pasted]) {
      expect(graphProblems(made.project)).toEqual([]);
      expect(featureOf(made, 'cut-2')).toMatchObject({ foldAllowance: { foldId: 'fold-2' } });
      expect(widthOf(made, 'cut-2')).toBeCloseTo(widthOf(added, CUT), 9);
    }
  });

  it('say the piece they fold round is missing where only one was taken, and are longer once it is said again', () => {
    const { pieces } = copyPieces(added.project, [SHELL]);
    const alone = run(
      emptyDocument('other'),
      pastePieces(pieces, { parts: ['shell-2'], features: ids, seams: [] }, null),
    );
    expect(diagnose(alone.project).map((d) => d.problem)).toContainEqual(
      expect.objectContaining({
        code: 'FOLD_ALLOWANCE_NOT_APPLIED',
        facts: expect.objectContaining({ why: 'other-piece-gone' }) as unknown,
      }),
    );
    const drawn = run(alone, removeFoldAllowance('fold-2'));
    expect(widthOf(drawn, 'cut-2')).toBeCloseTo(200, 9);
  });

  it('mirrored about the fold, does not carry the allowance onto what is mirrored', () => {
    const document = run(
      wallet(),
      addCutOut(SHELL, 'slot', circleAt(40, 40)),
      addFoldAllowance(FOLD),
      mirrorAcrossFold(['slot'], ['slot-2'], FOLD),
    );
    expect(boxOf(document, CUT).maxX - boxOf(document, 'slot-2').maxX).toBeCloseTo(
      boxOf(document, 'slot').minX,
      6,
    );
    expect(diagnose(document.project).map((d) => d.problem.code)).toEqual([]);
  });
});

describe('deleting a fold its outline is opened at', () => {
  const added = run(
    wallet(),
    ...stitching,
    addCutOut(SHELL, 'slot', circleAt(40, 40)),
    addFoldAllowance(FOLD),
    mirrorAcrossFold(['slot'], ['slot-2'], FOLD),
  );

  it('asks first, and deletes neither the outline nor what follows it', () => {
    const plan = planDelete(added.project, [FOLD]);
    expect(plan.allowances).toEqual([
      {
        from: 'fold',
        featureId: CUT,
        name: 'Outline',
        partId: SHELL,
        partName: 'Shell',
        freezable: true,
      },
    ]);
    expect(plan.dependents.map((d) => d.featureId)).toEqual(['slot-2']);
    expect(run(added, deleteFeatures([FOLD]))).toBe(added);
  });

  it('puts the outline back as drawn, or keeps it as long as it is, as asked', () => {
    const removed = run(added, deleteFeatures([FOLD], 'delete-dependents'));
    expect(featureOf(removed, CUT)).toEqual(featureOf(wallet(), CUT));
    expect(widthOf(removed, 'stitch')).toBeCloseTo(193, 9);

    const kept = run(added, deleteFeatures([FOLD], 'freeze-dependents'));
    expect(featureOf(kept, CUT)).toMatchObject({
      source: { kind: 'path' },
      frozenFrom: 'Fold (valley)',
    });
    expect(featureOf(kept, CUT)).not.toHaveProperty('foldAllowance');
    // Everything is where it was, the counterpart of the slot included.
    for (const id of [CUT, 'stitch', 'slot', 'slot-2']) {
      expect(boxOf(kept, id).minX).toBeCloseTo(boxOf(added, id).minX, 6);
      expect(boxOf(kept, id).maxX).toBeCloseTo(boxOf(added, id).maxX, 6);
    }
    expect(graphProblems(kept.project)).toEqual([]);
    expect(deleteFeatures([FOLD], 'freeze-dependents').labelFor?.(added)).toMatchObject({
      frozen: 2,
    });
  });

  it('keeps each run and dimension on its own corner of the kept outline', () => {
    const wedge = PathOps.polyline(
      [
        { x: 0, y: 0 },
        { x: 200, y: 0 },
        { x: 200, y: 60 },
        { x: 0, y: 40 },
      ],
      true,
    );
    // From the top-right corner to the bottom-left: past both partings.
    const document = run(
      wallet({ shell: pathPart(SHELL, CUT, 'Shell', wedge), fold: lineOf([100, 0], [100, 50]) }),
      addMeasurement(
        'across',
        'aligned',
        { kind: 'anchor', featureId: CUT, anchor: 1 },
        { kind: 'anchor', featureId: CUT, anchor: 3 },
      ),
      addFoldAllowance(FOLD),
    );
    const kept = run(document, deleteFeatures([FOLD], 'freeze-dependents'));
    const [was, is] = [boxOf(document, 'across'), boxOf(kept, 'across')];
    expect(is.maxX).toBeCloseTo(was.maxX, 6);
    expect(is.minY).toBeCloseTo(was.minY, 6);
    // The slanted edge has two corners more than it was drawn with.
    expect(PathOps.vertices(pathOf(kept.project, CUT))).toHaveLength(6);
  });

  it('keeps a hole placed from an edge at that edge of the kept outline', () => {
    // On each side the allowance moves, and in the middle of one it lengthens.
    const document = run(
      wallet(),
      ...[0, 1, 2].map((edge) =>
        addFeature(SHELL, snapAt(`snap-${String(edge)}`, CUT, place(edge, 12))),
      ),
      addFoldAllowance(FOLD),
    );
    const kept = run(document, deleteFeatures([FOLD], 'freeze-dependents'));
    for (const id of ['snap-0', 'snap-1', 'snap-2']) {
      expect(boxOf(kept, id).minX).toBeCloseTo(boxOf(document, id).minX, 6);
      expect(boxOf(kept, id).minY).toBeCloseTo(boxOf(document, id).minY, 6);
    }
    expect(boxOf(kept, 'snap-0').maxX - boxOf(kept, 'snap-2').minX).toBeCloseTo(
      widthOf(kept, CUT) - 20,
      6,
    );
  });

  it('goes with its piece, asking nothing', () => {
    expect(
      planDelete(
        added.project,
        added.project.parts[0]!.features.map((f) => f.id),
      ).allowances,
    ).toEqual([]);
    expect(run(added, deletePart(SHELL)).project.parts.map((p) => p.id)).toEqual([LINING]);
  });

  it('asks the same of the piece it folds with, whose thickness decides the length', () => {
    const lining = added.project.parts[1]!.features.map((f) => f.id);
    expect(planDelete(added.project, lining).allowances).toMatchObject([
      { from: 'fold', featureId: CUT, partId: SHELL, freezable: true },
    ]);
    expect(run(added, deletePart(LINING))).toBe(added);

    const removed = run(added, deletePart(LINING, 'delete-dependents'));
    expect(removed.project.parts.map((p) => p.id)).toEqual([SHELL]);
    expect(widthOf(removed, CUT)).toBeCloseTo(200, 9);
    const kept = run(added, deletePart(LINING, 'freeze-dependents'));
    expect(widthOf(kept, CUT)).toBeCloseTo(widthOf(added, CUT), 9);
    for (const { project } of [removed, kept]) expect(graphProblems(project)).toEqual([]);
  });

  it('is refused with the outline locked', () => {
    const locked = run(added, setFeatureLocked([CUT], true));
    for (const resolution of ['delete-dependents', 'freeze-dependents'] as const) {
      expect(run(locked, deleteFeatures([FOLD], resolution))).toBe(locked);
    }
  });
});

it('leaves drawn stitching where it was drawn, and says so', () => {
  const document = run(
    wallet(),
    addDrawnStitchLine(SHELL, 'seam', lineOf([110, 3], [197, 3], [197, 92], [110, 92])),
    addCutOut(SHELL, 'slot', circleAt(40, 40)),
  );
  expect(addFoldAllowanceRefusal(document.project, FOLD)).toMatchObject({
    facts: { why: 'drawn-beyond' },
  });
  // Drawn after, it is on the board where the maker put it, and is told of.
  const after = run(
    wallet(),
    addFoldAllowance(FOLD),
    addDrawnStitchLine(SHELL, 'seam', lineOf([110, 3], [197, 3], [197, 92], [110, 92])),
  );
  expect(diagnose(after.project).map((d) => d.problem.code)).toEqual(['DRAWN_BEYOND_FOLD']);
  expect(projectAsDrawn(after.project)).not.toBe(after.project);
  expect(approxEq(widthOf(after, 'seam'), 87, EPS_LENGTH)).toBe(true);
});
