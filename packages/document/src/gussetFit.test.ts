import { EPS_LENGTH, QUANTUM_MM, approxEq } from '@leathercad/core';
import {
  diagnose,
  findFeature,
  gussetReading,
  projectAsDrawn,
  seamStructureProblems,
  type Feature,
  type FeatureId,
  type GussetJoint,
  type Part,
  type PartId,
  type Seam,
  type SeamSide,
} from '@leathercad/domain';
import { MatOps, PathOps, type CornerRadii, type Rect } from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  addCutOut,
  addPart,
  addStitchHoles,
  addStitchLine,
  deleteFeatures,
  deletePart,
  deleteRefusal,
  duplicatePart,
  emptyDocument,
  flipFeatures,
  mirrorFeatures,
  planDelete,
  rectShape,
  rectanglePart,
  scaleFeatures,
  scaleRefusal,
  setDerivation,
  setFeatureLocked,
  setPartThickness,
  setShape,
  transformFeatures,
  translateFeatures,
} from './commands.js';
import type { Command, Document } from './document.js';
import {
  fitGusset,
  fitGussetRefusal,
  removeGussetFit,
  removeGussetFitRefusal,
  setSeamGusset,
} from './gussetFit.js';
import { editPathPoint, pathPointRefusal } from './pathPoints.js';
import { copyFeatures, copyPieces, pasteFeatures, pastePieces } from './pieces.js';
import { addSeam, removeSeam, removeSeamRefusal, setSeam } from './seams.js';
import { DocumentStore } from './store.js';
import { pathOf, run } from '../test/reading.js';

/**
 * A gusset fitted to its seam as a maker does it, takes it off and deletes
 * around it (9.1c). What it does to an outline is `packages/domain`'s to prove
 * (gusset.test.ts); this is the drawing it leaves behind.
 */

const FRONT = 'front' as PartId;
const BACK = 'back' as PartId;
const STRIP = 'strip' as PartId;
const CUT = 'strip-cut' as FeatureId;
const SEAM = 'seam';

const WHOLE_LINE: SeamSide['stretch'] = { kind: 'between', fromAnchor: 'start', toAnchor: 'end' };

const stitched = (
  part: PartId,
  cut: FeatureId,
  id: string,
  from: number,
  to: number,
): Command[] => [
  addStitchLine(part, `${id}-line`, cut),
  setDerivation(`${id}-line`, {
    type: 'offset',
    distanceMm: 3,
    side: 'inward',
    run: { kind: 'between', fromAnchor: from, toAnchor: to },
  }),
  addStitchHoles(part, `${id}-holes`, `${id}-line`),
];

const seam: Seam = {
  id: SEAM,
  a: { holeSetId: 'strip-holes', stretch: WHOLE_LINE },
  b: { holeSetId: 'front-holes', stretch: WHOLE_LINE },
};

/** Square at the top, rounded at the bottom. */
const panelShape = (width: number) =>
  ({
    ...rectShape({ x: 0, y: 0 }, width, 120),
    radii: { bottomLeft: 20, bottomRight: 20, topRight: 0, topLeft: 0 },
  }) as ReturnType<typeof rectShape>;

/** A front of 160 × 120 with rounded bottom corners, and a gusset strip of 360 × 40. */
function bag({
  strip = rectanglePart(STRIP, CUT, 'Gusset', rectShape({ x: 0, y: 200 }, 360, 40)),
  joint = 'round-panel',
}: { strip?: Part; joint?: GussetJoint } = {}): Document {
  return run(
    emptyDocument('doc'),
    addPart(rectanglePart(FRONT, 'front-cut', 'Front', panelShape(160))),
    addPart(strip),
    ...stitched(FRONT, 'front-cut', 'front', 2, 1),
    ...stitched(STRIP, CUT, 'strip', 3, 0),
    setPartThickness(FRONT, 2),
    setPartThickness(STRIP, 1.6),
    addSeam(seam),
    setSeamGusset(SEAM, { side: 'a', joint }),
  );
}

/** A strip of 360 drawn point by point, 40 mm high at one end and 30 at the other. */
function taperedStrip(): Part {
  const strip = rectanglePart(STRIP, CUT, 'Gusset', rectShape({ x: 0, y: 200 }, 360, 40));
  const path = PathOps.polyline(
    [
      { x: 0, y: 200 },
      { x: 360, y: 200 },
      { x: 360, y: 230 },
      { x: 0, y: 240 },
    ],
    true,
  );
  return {
    ...strip,
    features: [{ ...strip.features[0]!, source: { kind: 'path', path } } as Feature],
  };
}

interface MirroredBag {
  readonly radii: CornerRadii;
  readonly strip: Part;
  /** The corners of the back the strip is sewn between. */
  readonly from: number;
  readonly to: number;
}

/** A front of 160 × 120, the back that mirrors it, stitched all round, and a strip sewn to the back. */
function mirroredBag({ radii, strip, from, to }: MirroredBag): Document {
  return run(
    emptyDocument('doc'),
    addPart(
      rectanglePart(FRONT, 'front-cut', 'Front', {
        ...rectShape({ x: 0, y: 0 }, 160, 120),
        radii,
      } as ReturnType<typeof rectShape>),
    ),
    mirrorFeatures(
      ['front-cut'],
      ['back-cut'],
      { origin: { x: 200, y: 0 }, angleRad: Math.PI / 2 },
      [BACK],
    ),
    addPart(strip),
    addStitchLine(BACK, 'back-line', 'back-cut', 3),
    addStitchHoles(BACK, 'back-holes', 'back-line'),
    ...stitched(STRIP, CUT, 'strip', 3, 0),
    setPartThickness(BACK, 2),
    setPartThickness(STRIP, 1.6),
    addSeam({
      ...seam,
      b: {
        holeSetId: 'back-holes',
        stretch: { kind: 'between', fromAnchor: from, toAnchor: to },
      },
    }),
    setSeamGusset(SEAM, { side: 'a', joint: 'round-panel' }),
  );
}

const readingOf = ({ project }: Document) => {
  const reading = gussetReading(
    project,
    project.seams!.find((s) => s.id === SEAM)!,
  );
  if (reading?.kind !== 'reading') throw new Error(`no reading: ${reading?.why}`);
  return reading;
};

const boxOf = ({ project }: Document, id: FeatureId): Rect => PathOps.bbox(pathOf(project, id))!;
const widthOf = (document: Document, id: FeatureId): number => {
  const box = boxOf(document, id);
  return box.maxX - box.minX;
};
const featureOf = ({ project }: Document, id: FeatureId): Feature | undefined =>
  findFeature(project, id)?.feature;
const seamOf = ({ project }: Document) => project.seams?.find((s) => s.id === SEAM);
const why = ({ project }: Document): string | undefined => {
  const refusal = fitGussetRefusal(project, SEAM);
  return refusal?.code === 'GUSSET_FIT_REFUSED' ? refusal.facts.why : refusal?.code;
};
const slot = (id: string, x: number, y = 220) =>
  addCutOut(STRIP, id as FeatureId, {
    kind: 'shape',
    shape: { type: 'circle', centre: { x, y }, radius: 5 },
  });

describe('saying which piece is a gusset (9.1c)', () => {
  it('is one step, forgets a fit with the piece it was for, and is taken back whole', () => {
    const document = run(bag(), fitGusset(SEAM));
    expect(seamOf(document)?.gusset).toEqual({ side: 'a', joint: 'round-panel', fit: 'end' });
    const joined = run(document, setSeamGusset(SEAM, { side: 'a', joint: 'turned' }));
    expect(seamOf(joined)?.gusset).toEqual({ side: 'a', joint: 'turned', fit: 'end' });
    const swapped = run(document, setSeamGusset(SEAM, { side: 'b', joint: 'turned' }));
    expect(seamOf(swapped)?.gusset).toEqual({ side: 'b', joint: 'turned' });
    const none = run(document, setSeamGusset(SEAM, undefined));
    expect(seamOf(none)).not.toHaveProperty('gusset');
    // Nothing said again is nothing done.
    expect(run(none, setSeamGusset(SEAM, undefined))).toBe(none);
    expect(run(joined, setSeamGusset(SEAM, { side: 'a', joint: 'turned' }))).toBe(joined);
    expect(run(joined, setSeamGusset('gone', { side: 'a' }))).toBe(joined);
  });
});

describe('fitting a gusset (9.1c)', () => {
  it('makes the outline the length it needs, in one step that undo takes back whole', () => {
    const store = new DocumentStore(bag());
    const before = store.getState().document;
    const { neededMm } = readingOf(before);
    expect(fitGussetRefusal(before.project, SEAM)).toBeNull();
    store.dispatch(fitGusset(SEAM));
    const after = store.getState().document;
    expect(widthOf(after, CUT)).toBeCloseTo(neededMm, 9);
    expect(readingOf(after).differenceMm).toBeCloseTo(0, 9);
    // What was drawn is untouched, and undo is the same document.
    expect(featureOf(after, CUT)).toBe(featureOf(before, CUT));
    store.undo();
    expect(store.getState().document).toBe(before);
    store.redo();
    expect(store.getState().document).toBe(after);
    store.dispatch(removeGussetFit(SEAM));
    expect(store.getState().document).toEqual(before);
  });

  it('comes off to exactly the drawing, whatever was changed while it was fitted', () => {
    const change = fc.oneof(
      fc.integer({ min: 5, max: 30 }).map((t) => setPartThickness(STRIP, t / 10)),
      fc
        .integer({ min: 100, max: 300 })
        .map((w) => setShape('front-cut' as FeatureId, panelShape(w))),
      fc.integer({ min: -50, max: 50 }).map((x) => translateFeatures([CUT], { x, y: 0 })),
      fc.constant(flipFeatures([CUT], 'horizontal')),
      fc
        .constantFrom<GussetJoint>('turned', 'on-panel', 'round-panel')
        .map((joint) => setSeamGusset(SEAM, { side: 'a', joint })),
    );
    fc.assert(
      fc.property(fc.array(change, { maxLength: 6 }), (steps) => {
        const [plain, fitted] = [run(bag(), ...steps), run(bag(), fitGusset(SEAM), ...steps)];
        expect(readingOf(fitted).differenceMm).toBeCloseTo(0, 6);
        // Dragged, flipped and typed at, the drawing is the same one — a flip
        // is about the middle of what is on the board, so it may stand elsewhere.
        const drawn = run(fitted, removeGussetFit(SEAM));
        expect(drawn.project.seams).toEqual(plain.project.seams);
        // Two flips about two middles round differently, by 1e-13 mm.
        expect(widthOf(drawn, CUT)).toBeCloseTo(widthOf(plain, CUT), 9);
        expect(projectAsDrawn(fitted.project)).toEqual(drawn.project);
      }),
      { numRuns: 100 },
    );
  });

  it('moves the right end, or the top of one standing upright', () => {
    const { differenceMm } = readingOf(bag());
    const level = run(bag(), fitGusset(SEAM));
    expect(boxOf(level, CUT)).toMatchObject({
      minX: 0,
      maxX: expect.closeTo(360 + differenceMm, 9),
    });
    const turned = run(bag(), transformFeatures([CUT], MatOps.fromRotation(Math.PI / 2)));
    const upright = run(turned, fitGusset(SEAM));
    expect(boxOf(upright, CUT).minY).toBeCloseTo(boxOf(turned, CUT).minY, 6);
    expect(boxOf(upright, CUT).maxY).toBeCloseTo(boxOf(turned, CUT).maxY + differenceMm, 6);
  });

  it('is flipped as one step, even when the end that moves is all that changes', () => {
    // A wider piece about the drawn strip's own middle, flipped with it: both
    // outlines land on themselves, and only the seam says it was done.
    const about = addPart(
      rectanglePart('wide', 'wide-cut', 'Wide', rectShape({ x: -40, y: 300 }, 440, 40)),
    );
    const store = new DocumentStore(run(bag(), about, fitGusset(SEAM)));
    const before = store.getState().document;
    const { differenceMm } = readingOf(bag());
    store.dispatch(flipFeatures([CUT, 'wide-cut' as FeatureId], 'horizontal'));
    const after = store.getState().document;
    expect(after.project.parts).toEqual(before.project.parts);
    expect(seamOf(after)?.gusset?.fit).toBe('start');
    expect(boxOf(after, CUT)).toMatchObject({
      minX: expect.closeTo(-differenceMm, 9),
      maxX: expect.closeTo(360, 9),
    });
    store.undo();
    expect(store.getState().document).toBe(before);
  });

  it('moves the end with nothing drawn on it, and refuses by name with something on both', () => {
    const right = run(bag(), slot('slot', 300), fitGusset(SEAM));
    expect(boxOf(right, CUT).maxX).toBeCloseTo(360, 9);
    expect(diagnose(right.project).map((d) => d.problem.code)).not.toContain('DRAWN_BEYOND_FIT');
    const both = run(bag(), slot('slot', 300), slot('other', 60));
    expect(fitGussetRefusal(both.project, SEAM)).toMatchObject({
      code: 'GUSSET_FIT_REFUSED',
      facts: { why: 'drawn-beyond', gussetName: 'Gusset', panelName: 'Front' },
    });
    expect(run(both, fitGusset(SEAM))).toBe(both);
  });

  it('says why it cannot, and changes nothing', () => {
    const refused = (document: Document, reason: string) => {
      expect(why(document)).toBe(reason);
      expect(run(document, fitGusset(SEAM))).toBe(document);
    };
    refused(run(bag(), setSeamGusset(SEAM, undefined)), 'side-missing');
    refused(run(bag(), setSeamGusset(SEAM, { side: 'a' })), 'joint-not-said');
    refused(run(bag(), setPartThickness(STRIP, null)), 'thickness-not-said');
    refused(run(bag(), fitGusset(SEAM)), 'already');
    refused(run(bag(), setFeatureLocked([CUT], true)), 'FEATURE_LOCKED');
    refused(
      run(
        bag(),
        setSeam({
          ...seam,
          a: { ...seam.a, stretch: { kind: 'from', anchor: 'start', toward: 'next' } },
        }),
      ),
      'length-follows',
    );
    // The panel sewn round the gusset: its own stitching is no straight strip.
    refused(
      run(bag(), setSeamGusset(SEAM, { side: 'b', joint: 'round-panel' })),
      'gusset-not-straight',
    );
  });

  it('fits one gusset to one seam, and the seam along its other edge reads the result', () => {
    const second: Seam = { ...seam, id: 'seam-2', a: { ...seam.a, holeSetId: 'far-holes' } };
    const document = run(
      bag(),
      ...stitched(STRIP, CUT, 'far', 1, 2),
      addSeam(second),
      setSeamGusset('seam-2', { side: 'a', joint: 'round-panel' }),
      fitGusset(SEAM),
    );
    expect(fitGussetRefusal(document.project, 'seam-2')).toMatchObject({
      facts: { why: 'already' },
    });
    const other = gussetReading(document.project, document.project.seams![1]!);
    expect(other).toMatchObject({ kind: 'reading', differenceMm: expect.closeTo(0, 9) });
  });

  it('is refused off a locked outline, as is the seam that carries it', () => {
    const locked = run(bag(), fitGusset(SEAM), setFeatureLocked([CUT], true));
    expect(removeGussetFitRefusal(locked.project, SEAM)?.code).toBe('FEATURE_LOCKED');
    expect(run(locked, removeGussetFit(SEAM))).toBe(locked);
    expect(removeSeamRefusal(locked.project, SEAM)?.code).toBe('FEATURE_LOCKED');
    expect(run(locked, removeSeam(SEAM))).toBe(locked);
    // Nor by saying that something else is the gusset.
    expect(run(locked, setSeamGusset(SEAM, undefined))).toBe(locked);
    expect(run(locked, setSeamGusset(SEAM, { side: 'b' }))).toBe(locked);
    expect(run(locked, setSeam({ ...seam, a: seam.b, b: seam.a }))).toBe(locked);
    // A seam with nothing fitted comes off whatever is locked.
    const plain = run(bag(), setFeatureLocked([CUT], true));
    expect(removeSeamRefusal(plain.project, SEAM)).toBeNull();
    expect(run(plain, removeSeam(SEAM)).project.seams).toEqual([]);
  });
});

describe('editing round a fitted gusset (9.1c)', () => {
  const fitted = run(bag(), fitGusset(SEAM));

  it('moves, turns and turns over with its piece, still fitted at the same end of the leather', () => {
    const marked = run(bag(), slot('slot', 60), fitGusset(SEAM));
    fc.assert(
      fc.property(
        fc.double({ min: -3, max: 3, noNaN: true }),
        fc.integer({ min: -200, max: 200 }),
        fc.boolean(),
        (angle, x, over) => {
          const matrix = MatOps.composeAll(
            over ? MatOps.fromScale(-1, 1) : MatOps.IDENTITY,
            MatOps.fromRotation(angle),
            MatOps.fromTranslation({ x, y: 40 }),
          );
          const moved = run(marked, transformFeatures([CUT, 'slot'], matrix));
          expect(approxEq(readingOf(moved).differenceMm, 0, 100 * EPS_LENGTH)).toBe(true);
          expect(diagnose(moved.project).map((d) => d.problem.code)).not.toContain(
            'DRAWN_BEYOND_FIT',
          );
          // The same outline, moved: every corner is where the matrix takes one.
          const expected = PathOps.vertices(PathOps.transform(pathOf(marked.project, CUT), matrix));
          for (const corner of PathOps.vertices(pathOf(moved.project, CUT))) {
            const off = Math.min(
              ...expected.map((e) => Math.hypot(e.x - corner.x, e.y - corner.y)),
            );
            expect(off).toBeLessThan(QUANTUM_MM);
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it('refuses a scale and a dragged corner by name, since neither is where it was drawn', () => {
    const doubled = { pivot: { x: 0, y: 0 }, factors: { x: 2, y: 2 } };
    expect(scaleRefusal(fitted.project, [CUT], doubled)).toMatchObject({
      code: 'GUSSET_FITTED',
      facts: { featureName: 'Outline' },
    });
    expect(run(fitted, scaleFeatures([CUT], doubled))).toBe(fitted);
    const path = PathOps.polyline(
      [
        { x: 0, y: 200 },
        { x: 360, y: 200 },
        { x: 360, y: 240 },
        { x: 0, y: 240 },
      ],
      true,
    );
    const strip = rectanglePart(STRIP, CUT, 'Gusset', rectShape({ x: 0, y: 200 }, 360, 40));
    const drawn = run(
      bag({
        strip: {
          ...strip,
          features: [{ ...strip.features[0]!, source: { kind: 'path', path } } as Feature],
        },
      }),
    );
    const edit = { kind: 'move', featureId: CUT, vertex: 2, to: { x: 350, y: 240 } } as const;
    expect(pathPointRefusal(drawn.project, edit)).toBeNull();
    const longer = run(drawn, fitGusset(SEAM));
    expect(pathPointRefusal(longer.project, edit)?.code).toBe('GUSSET_FITTED');
    expect(run(longer, editPathPoint(edit))).toBe(longer);
  });

  it('keeps what a seam says of its gusset through an edit, unless that side is another piece', () => {
    const shorter: SeamSide = {
      holeSetId: 'front-holes',
      stretch: { kind: 'between', fromAnchor: 'end', toAnchor: 'start' },
    };
    const edited = run(fitted, setSeam({ ...seam, b: shorter }));
    expect(seamOf(edited)?.gusset).toEqual(seamOf(fitted)?.gusset);
    const swapped = run(fitted, setSeam({ ...seam, a: seam.b, b: seam.a }));
    expect(seamOf(swapped)).not.toHaveProperty('gusset');
  });
});

describe('deleting what a gusset is fitted to (9.1c)', () => {
  const fitted = run(bag(), fitGusset(SEAM));
  const { neededMm } = readingOf(fitted);

  it('asks, and takes the gusset back as it was drawn or keeps it as long as it is', () => {
    const plan = planDelete(fitted.project, ['front-holes']);
    expect(plan.allowances).toEqual([
      {
        from: 'seam',
        featureId: CUT,
        name: 'Outline',
        partId: STRIP,
        partName: 'Gusset',
        freezable: true,
      },
    ]);
    expect(run(fitted, deleteFeatures(['front-holes']))).toBe(fitted);

    const removed = run(fitted, deleteFeatures(['front-holes'], 'delete-dependents'));
    expect(widthOf(removed, CUT)).toBeCloseTo(360, 9);
    expect(removed.project.seams).toEqual([]);

    const kept = run(fitted, deleteFeatures(['front-holes'], 'freeze-dependents'));
    // Still a rectangle whose width can be typed, to the storage quantum.
    expect(featureOf(kept, CUT)).toMatchObject({
      source: { kind: 'shape', shape: { type: 'rect' } },
    });
    expect(approxEq(widthOf(kept, CUT), neededMm, QUANTUM_MM)).toBe(true);
    expect(boxOf(kept, CUT).minX).toBeCloseTo(0, 3);
    expect(kept.project.seams).toEqual([]);
  });

  it('keeps it when the whole panel goes, and says nothing of it when the gusset goes too', () => {
    const kept = run(fitted, deletePart(FRONT, 'freeze-dependents'));
    expect(approxEq(widthOf(kept, CUT), neededMm, QUANTUM_MM)).toBe(true);
    expect(planDelete(fitted.project, [CUT]).allowances).toEqual([]);
  });

  it('keeps a drawn outline as a path, with its stitching still on its corners', () => {
    const document = run(bag({ strip: taperedStrip() }), fitGusset(SEAM));
    const kept = run(document, deleteFeatures(['front-holes'], 'freeze-dependents'));
    expect(featureOf(kept, CUT)).toMatchObject({ source: { kind: 'path' }, frozenFrom: 'Front' });
    expect(pathOf(kept.project, CUT)).toEqual(pathOf(document.project, CUT));
    expect(pathOf(kept.project, 'strip-line')).toEqual(pathOf(document.project, 'strip-line'));
  });

  it('is refused where the gusset is locked, as its length would change', () => {
    const locked = run(fitted, setFeatureLocked([CUT], true));
    expect(deleteRefusal(locked.project, ['front-holes'])?.code).toBe('FEATURE_LOCKED');
  });
});

describe('copying a fitted gusset (9.1c)', () => {
  const fitted = run(bag(), fitGusset(SEAM));
  const { neededMm } = readingOf(fitted);
  const idsFor = (features: number, seams = 0) => ({
    parts: ['p1', 'p2', 'p3'] as PartId[],
    features: Array.from({ length: features }, (_, i) => `f${i}` as FeatureId),
    seams: Array.from({ length: seams }, (_, i) => `s${i}`),
  });

  it('gives a duplicate the length it has, not the length it was drawn', () => {
    const copy = run(fitted, duplicatePart(STRIP, 'p1' as PartId, idsFor(3).features));
    expect(approxEq(widthOf(copy, 'f0' as FeatureId), neededMm, QUANTUM_MM)).toBe(true);
    // The original goes on following its seam.
    expect(copy.project.seams).toEqual(fitted.project.seams);
    expect(featureOf(copy, CUT)).toBe(featureOf(fitted, CUT));
  });

  it('keeps the length copied alone, and the fit copied with its panel', () => {
    const alone = copyPieces(fitted.project, [STRIP]).pieces;
    expect(alone.seams).toEqual([]);
    const pasted = run(emptyDocument('other'), pastePieces(alone, idsFor(3), null));
    expect(approxEq(widthOf(pasted, 'f0' as FeatureId), neededMm, QUANTUM_MM)).toBe(true);

    const both = copyPieces(fitted.project, [FRONT, STRIP]).pieces;
    const pair = run(emptyDocument('other'), pastePieces(both, idsFor(6, 1), null));
    expect(pair.project.seams![0]).toMatchObject({ id: 's0', gusset: { side: 'a', fit: 'end' } });
    expect(widthOf(pair, 'f3' as FeatureId)).toBeCloseTo(neededMm, 6);
    const thinner = run(pair, setPartThickness('p2' as PartId, 0.8));
    expect(widthOf(thinner, 'f3' as FeatureId)).toBeCloseTo(neededMm - Math.PI * 0.4, 6);
  });

  it('keeps the length when its seam names a corner the copied panel does not show', () => {
    // The two roundings of 60 use up the back's 120 mm side: drawn, it has no corner there.
    const before = run(
      mirroredBag({
        radii: { bottomLeft: 20, bottomRight: 60, topRight: 60, topLeft: 0 },
        strip: rectanglePart(STRIP, CUT, 'Gusset', rectShape({ x: 0, y: 200 }, 300, 40)),
        from: 2,
        to: 1,
      }),
      fitGusset(SEAM),
    );
    expect(widthOf(before, CUT)).toBeCloseTo(352.9292, 4);

    const { pieces, frozen, unsewn } = copyPieces(before.project, [BACK, STRIP]);
    expect(pieces.seams).toEqual([]);
    expect(frozen).toEqual([{ featureName: 'Outline mirrored', partName: 'Front mirrored' }]);
    expect(unsewn).toEqual([{ aPartName: 'Gusset', bPartName: 'Front mirrored' }]);
    const pasted = run(before, pastePieces(pieces, idsFor(6), null));
    expect(widthOf(pasted, 'f3' as FeatureId)).toBeCloseTo(352.9292, 4);
    // With the front it mirrors, the back has all four corners, and the seam comes too.
    const whole = copyPieces(before.project, [FRONT, BACK, STRIP]);
    expect(whole.pieces.seams).toEqual(before.project.seams);
    expect(whole.unsewn).toEqual([]);
  });

  it('measures what the original measured, whether its seam came with it or not', () => {
    const radius = fc.constantFrom(0, 20, 40, 60, 80, 120);
    const corner = fc.integer({ min: 0, max: 3 });
    const strip = fc.oneof(
      fc
        .integer({ min: 150, max: 600 })
        .map((width) =>
          rectanglePart(STRIP, CUT, 'Gusset', rectShape({ x: 0, y: 200 }, width, 40)),
        ),
      fc.constant(taperedStrip()),
    );
    fc.assert(
      fc.property(
        fc.record({
          radii: fc.record({
            bottomLeft: radius,
            bottomRight: radius,
            topRight: radius,
            topLeft: radius,
          }),
          from: corner,
          to: corner,
          strip,
        }),
        fc.constantFrom([STRIP], [BACK, STRIP], [FRONT, BACK, STRIP]),
        (spec, taken) => {
          const drawn = mirroredBag(spec);
          fc.pre(fitGussetRefusal(drawn.project, SEAM) === null);
          const before = run(drawn, fitGusset(SEAM));
          const { pieces, unsewn } = copyPieces(before.project, taken);
          const pasted = run(emptyDocument('other'), pastePieces(pieces, idsFor(9, 1), null));
          expect(seamStructureProblems(structuredClone(pasted.project))).toEqual([]);

          const cut = `f${String(pieces.parts.flatMap((p) => p.features).length - 3)}` as FeatureId;
          expect(Math.abs(widthOf(pasted, cut) - widthOf(before, CUT))).toBeLessThan(QUANTUM_MM);
          // Each seam between two copied pieces came, or is said to be left out.
          expect(pieces.seams.length + unsewn.length).toBe(taken.includes(BACK) ? 1 : 0);
          for (const { gusset } of pieces.seams) expect(gusset).toHaveProperty('fit');
        },
      ),
      { numRuns: 200 },
    );
  });

  it('forgets the gusset when both sides are pasted into one piece', () => {
    const { copied } = copyFeatures(fitted.project, [
      'front-line',
      'front-holes',
      'strip-line',
      'strip-holes',
    ]);
    expect(copied.seams).toHaveLength(1);
    const other = run(
      emptyDocument('other'),
      addPart(
        rectanglePart(
          'p9' as PartId,
          'cut-9' as FeatureId,
          'Panel',
          rectShape({ x: 0, y: 0 }, 900, 900),
        ),
      ),
      pasteFeatures(copied, idsFor(4, 1), 'p9' as PartId, null),
    );
    expect(other.project.seams![0]).not.toHaveProperty('gusset');
    expect(widthOf(other, 'cut-9' as FeatureId)).toBe(900);
  });
});
