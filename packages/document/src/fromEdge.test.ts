import { EPS_LENGTH, FILE_STEP, QUANTUM_MM, quantise, type Mm } from '@leathercad/core';
import {
  diagnose,
  evaluate,
  measureOnEdge,
  type CutContour,
  type FromEdge,
  type HardwareHole,
  type ParametricShape,
  type Project,
} from '@leathercad/domain';
import { MatOps, PathOps, Vec2Ops, polyline, type Mat2x3, type Vec2 } from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  arrangeFeatures,
  arrangementRefusal,
  moveFeaturesBy,
  moveRefusal,
  placeFeatures,
} from './arrange.js';
import {
  addAllowancePart,
  addCutOut,
  addFeature,
  addFoldLine,
  addHardwareHole,
  addPart,
  circleShape,
  deleteFeatures,
  duplicatePart,
  emptyDocument,
  flipFeatures,
  flipRefusal,
  mirrorAcrossFold,
  mirrorFeatures,
  pathPart,
  pieceScope,
  rectShape,
  rectanglePart,
  scaleFeatures,
  scaleRefusal,
  setCountedElsewhere,
  setDerivation,
  setFastener,
  setFeatureLocked,
  setFeatureVisible,
  setFoldNesting,
  setPartThickness,
  setShape,
  setSource,
  setSourceRefusal,
  shapePart,
  transformFeatures,
  transformRefusal,
  translateFeatures,
} from './commands.js';
import type { Command, Document } from './document.js';
import { addFoldAllowance } from './foldAllowance.js';
import {
  distancesFrom,
  edgesToKeepFrom,
  placeFreelyRefusal,
  placeFromEdgeRefusal,
  placeHardwareFreely,
  placeHardwareFromEdge,
  wayAlong,
  type HoleFromEdge,
} from './fromEdge.js';
import { DocumentStore } from './store.js';
import { centreOf, fromSide, middle, opOf, place, snapAt } from '../test/edges.js';
import { boxOf, featureIn, pathOf, run } from '../test/reading.js';

/**
 * A hole kept at its distances from an edge, and what moving it does (9.24b).
 *
 * A rectangle's edges are numbered from the corner each starts at: 0 up the
 * right side, 1 back along the top, 2 down the left, 3 along the bottom.
 */

/** As far as a hole may be from where it was: two distances, each kept to a file's decimals. */
const UNSEEN = 2 * FILE_STEP;

const at = (x: number, y: number): Vec2 => ({ x, y });

const flap = (...more: Command[]): Document =>
  run(
    emptyDocument('doc'),
    addPart(rectanglePart('flap', 'outline', 'Flap', rectShape(at(0, 0), 100, 60))),
    ...more,
  );

/** A free snap at a place on the flap. */
const freeSnap = (x: number, y: number) => addHardwareHole('flap', 'snap', at(x, y), 2, 'snap');

const near = ({ x, y }: Vec2) => ({ x: expect.closeTo(x, 5), y: expect.closeTo(y, 5) });

/** Rounded right down the right side, which leaves nothing of it straight. */
const ROUND_RIGHT = { bottomLeft: 0, bottomRight: 30, topRight: 30, topLeft: 0 };

const codesOf = (project: Project): string[] =>
  diagnose(project).map(({ problem }) => problem.code);

const mm = (min: number, max: number) => fc.double({ min, max, noNaN: true }).map(quantise);

/** Any flap: any size, roundings and turn. */
const arbRect: fc.Arbitrary<ParametricShape> = fc
  .record({
    width: mm(30, 300),
    height: mm(30, 300),
    radii: fc.record({
      bottomLeft: mm(0, 14),
      bottomRight: mm(0, 14),
      topLeft: mm(0, 14),
      topRight: mm(0, 14),
    }),
    rotation: fc.double({ min: -4, max: 4, noNaN: true }),
  })
  .map((rect) => ({ type: 'rect', origin: at(12, -7), ...rect }));

const arbPoint = fc.record({ x: mm(-60, 360), y: mm(-60, 360) });

const arbAlong: fc.Arbitrary<FromEdge['along']> = fc.oneof(
  mm(-40, 40).map(middle),
  fc
    .tuple(fc.constantFrom('before' as const, 'after' as const), mm(-5, 40))
    .map(([side, insetMm]) => fromSide(side, insetMm)),
);
const arbPlace = fc
  .tuple(fc.integer({ min: 0, max: 3 }), mm(-5, 40), arbAlong)
  .map((op) => place(...op));

describe('keeping a hole from an edge', () => {
  it('chooses the nearest one, at the distances the hole has', () => {
    const kept = (x: number, y: number) =>
      opOf(run(flap(freeSnap(x, y)), placeHardwareFromEdge('snap')).project);
    expect(kept(88, 35)).toEqual(place(0, 12, middle(5)));
    expect(kept(30, 52)).toEqual(place(1, 8, middle(20)));
    expect(kept(50, 9)).toEqual(place(3, 9, middle(0)));
  });

  it('chooses a cut-out’s where that is nearer', () => {
    const window = { kind: 'shape', shape: rectShape(at(30, 20), 20, 10) } as const;
    const before = flap(addCutOut('flap', 'window', window), freeSnap(54, 25));
    const kept = run(before, placeHardwareFromEdge('snap')).project;
    expect(featureIn(kept, 'snap')?.source).toMatchObject({ sourceId: 'window' });
    expect(opOf(kept)).toEqual(place(0, 4, middle(0)));

    // As near both: the outline, which the piece always has.
    const between = run(before, translateFeatures(['snap'], at(21, 0)));
    const chosen = run(between, placeHardwareFromEdge('snap')).project;
    expect(featureIn(chosen, 'snap')?.source).toMatchObject({ sourceId: 'outline' });
  });

  it('chooses among the edges the board shows: not a hidden one’s, a locked one’s like any other', () => {
    const window = { kind: 'shape', shape: rectShape(at(30, 20), 20, 10) } as const;
    const before = flap(addCutOut('flap', 'window', window), freeSnap(54, 25));
    const from = (...first: Command[]) => {
      const { project } = run(before, ...first, placeHardwareFromEdge('snap'));
      return featureIn(project, 'snap')?.source;
    };
    expect(from()).toMatchObject({ sourceId: 'window' });
    expect(from(setFeatureLocked(['window'], true))).toMatchObject({ sourceId: 'window' });
    expect(from(setFeatureVisible(['window'], false))).toMatchObject({ sourceId: 'outline' });
    const unseen = run(before, setFeatureVisible(['window', 'outline'], false));
    expect(placeFromEdgeRefusal(unseen.project, 'snap')?.code).toBe('NO_STRAIGHT_EDGE');
  });

  it('does not move the hole, on any piece, and neither does placing it freely again', () => {
    fc.assert(
      fc.property(arbRect, arbPoint, fc.option(arbRect), (shape, point, cutOut) => {
        const before = flap(
          setShape('outline', shape),
          ...(cutOut === null
            ? []
            : [addCutOut('flap', 'window', { kind: 'shape', shape: cutOut })]),
          freeSnap(point.x, point.y),
        );
        const kept = run(before, placeHardwareFromEdge('snap'));
        expect(opOf(kept.project).radiusMm).toBe(2);
        expect(Vec2Ops.dist(centreOf(kept.project), point)).toBeLessThan(UNSEEN);

        const free = run(kept, placeHardwareFreely('snap')).project;
        expect(featureIn(free, 'snap')?.source).toMatchObject({
          kind: 'shape',
          shape: { type: 'circle', radius: 2 },
        });
        expect(centreOf(free)).toEqual(centreOf(kept.project));
      }),
    );
  });

  it('is what it was in all but its place: its hardware, its name, and whether it is counted', () => {
    const before = flap(
      freeSnap(88, 30),
      setFastener('snap', { name: 'Line 24 snap', widthMm: 14.3 }),
      setCountedElsewhere('snap', true),
    );
    const { source: _was, ...said } = featureIn(before.project, 'snap') as HardwareHole;
    const kept = run(before, placeHardwareFromEdge('snap'));
    expect(featureIn(kept.project, 'snap')).toMatchObject(said);
    expect(featureIn(run(kept, placeHardwareFreely('snap')).project, 'snap')).toEqual(
      featureIn(before.project, 'snap'),
    );
  });

  it('is one step each, and undoing them leaves the project as it was', () => {
    const store = new DocumentStore(flap(freeSnap(88, 35)));
    const seen = [store.getState().document.project];
    for (const command of [placeHardwareFromEdge('snap'), placeHardwareFreely('snap')]) {
      store.dispatch(command);
      seen.push(store.getState().document.project);
    }
    expect(store.getState().undoLabel).toEqual({ action: 'place-freely' });
    store.undo();
    expect(store.getState().document.project).toBe(seen[1]);
    expect(store.getState().undoLabel).toEqual({ action: 'place-from-edge' });
    store.undo();
    expect(store.getState().document.project).toBe(seen[0]);
    expect(store.getState().canUndo).toBe(false);
  });

  it('is no step for a hole that is placed so already', () => {
    const free = flap(freeSnap(88, 35));
    expect(placeHardwareFreely('snap').apply(free)).toBe(free);
    const kept = run(free, placeHardwareFromEdge('snap'));
    expect(placeHardwareFromEdge('snap').apply(kept)).toBe(kept);
  });

  it('takes a hole kept from a deleted original, which is drawn and no circle to type', () => {
    const across = { origin: at(50, 0), angleRad: Math.PI / 2 };
    const before = run(
      flap(freeSnap(88, 30), mirrorFeatures(['snap'], ['pair'], across)),
      deleteFeatures(['snap'], 'freeze-dependents'),
    );
    expect(featureIn(before.project, 'pair')).toMatchObject({ source: { kind: 'path' } });
    const kept = run(before, placeHardwareFromEdge('pair')).project;
    expect(opOf(kept, 'pair')).toEqual(place(2, 12, middle(0)));
    // It follows something again, so it is no longer *kept from* anything.
    expect(featureIn(kept, 'pair')).not.toHaveProperty('frozenFrom');
  });
});

describe('why a hole cannot be kept from an edge, or placed freely', () => {
  const refused = (document: Document, id = 'snap') => {
    expect(placeHardwareFromEdge(id).apply(document)).toBe(document);
    return placeFromEdgeRefusal(document.project, id);
  };

  it('is that it is locked', () => {
    const locked = flap(freeSnap(88, 30), setFeatureLocked(['snap'], true));
    expect(refused(locked)?.code).toBe('FEATURE_LOCKED');
    const kept = flap(
      freeSnap(88, 30),
      placeHardwareFromEdge('snap'),
      setFeatureLocked(['snap'], true),
    );
    expect(placeFreelyRefusal(kept.project, 'snap')?.code).toBe('FEATURE_LOCKED');
    expect(placeHardwareFreely('snap').apply(kept)).toBe(kept);
    // Its outline locked is no matter: that does not change.
    const outline = flap(freeSnap(88, 30), setFeatureLocked(['outline'], true));
    expect(refused(run(outline, setFeatureLocked(['snap'], true)))).not.toBeNull();
    expect(placeFromEdgeRefusal(outline.project, 'snap')).toBeNull();
  });

  it('is that the piece has no straight edge, or no outline', () => {
    const about = { featureId: 'snap', featureName: 'Snap 4 mm' };
    const round = run(
      emptyDocument('doc'),
      addPart(shapePart('flap', 'outline', 'Coaster', circleShape(at(0, 0), 40))),
      freeSnap(10, 0),
    );
    expect(refused(round)).toEqual({ code: 'NO_STRAIGHT_EDGE', facts: about });
    const slotted = run(
      round,
      addCutOut('flap', 'slot', { kind: 'shape', shape: rectShape(at(-20, -5), 10, 5) }),
    );
    expect(placeFromEdgeRefusal(slotted.project, 'snap')).toBeNull();

    const bare = flap(freeSnap(10, 10), deleteFeatures(['outline']));
    expect(refused(bare)).toEqual({ code: 'NO_STRAIGHT_EDGE', facts: about });
  });

  it('is that its place is its original’s', () => {
    const across = { origin: at(50, 0), angleRad: Math.PI / 2 };
    const pair = flap(
      freeSnap(88, 30),
      placeHardwareFromEdge('snap'),
      mirrorFeatures(['snap'], ['pair'], across),
    );
    const why = {
      code: 'PLACED_BY_ORIGINAL',
      facts: { featureId: 'pair', featureName: 'Snap 4 mm mirrored', sourceName: 'Snap 4 mm' },
    };
    expect(refused(pair, 'pair')).toEqual(why);
  });

  it('is that there is no such hole, or it has no place', () => {
    const lost = flap(addFeature('flap', snapAt('snap', 'outline', place(7, 12))));
    expect(placeFreelyRefusal(lost.project, 'snap')?.code).toBe('HOLE_NOT_PLACED');
    expect(placeHardwareFreely('snap').apply(lost)).toBe(lost);
    expect(refused(lost, 'gone')?.code).toBe('FEATURE_MISSING');
    expect(placeFreelyRefusal(lost.project, 'gone')?.code).toBe('FEATURE_MISSING');
    // Only a hole for hardware is placed so.
    expect(refused(lost, 'outline')).not.toBeNull();
  });
});

// ——— Moved ——————————————————————————————————————————————————————————————

/** Every kind of contour a hole can follow, turned and placed anyhow, holding one snap. */
const arbKept: fc.Arbitrary<Document> = fc
  .tuple(
    arbRect,
    arbPlace,
    fc.constantFrom('outline', 'cut-out', 'drawn', 'clockwise', 'mirrored', 'grown', 'turned'),
  )
  .map(([shape, op, on]) => {
    const outlined = flap(setShape('outline', shape));
    const snap = (sourceId: string, partId = 'flap') =>
      addFeature(partId, snapAt('snap', sourceId, op));
    switch (on) {
      case 'cut-out':
        return run(flap(), addCutOut('flap', 'window', { kind: 'shape', shape }), snap('window'));
      case 'mirrored': {
        const axis = { origin: at(-20, 5), angleRad: 1.1 };
        return run(
          outlined,
          mirrorFeatures(['outline'], ['other'], axis, ['pair']),
          snap('other', 'pair'),
        );
      }
      case 'grown':
        return run(
          emptyDocument('doc'),
          addAllowancePart('flap', 'stitch', 'grown', { kind: 'shape', shape }),
          snap('grown'),
        );
      case 'turned':
        // The piece itself placed and turned on the board, with its hole on it.
        return run(
          outlined,
          snap('outline'),
          transformFeatures(['outline', 'snap'], MatOps.fromRotationAround(at(30, 5), 0.7)),
          translateFeatures(['outline', 'snap'], at(11, 6)),
        );
      case 'outline':
        return run(outlined, snap('outline'));
      default: {
        const corners = [at(0, 0), at(100, 4), at(90, 70), at(-6, 60)];
        return run(
          emptyDocument('doc'),
          addPart(
            pathPart(
              'flap',
              'outline',
              'Flap',
              polyline(on === 'clockwise' ? [...corners].reverse() : corners, true),
            ),
          ),
          snap('outline'),
        );
      }
    }
  });

const arbDelta = fc.record({ x: mm(-30, 30), y: mm(-30, 30) });

describe('a hole kept from an edge, moved', () => {
  it('goes exactly as far as it is dragged, nudged or typed, and is kept still', () => {
    fc.assert(
      fc.property(arbKept, arbDelta, (before, delta) => {
        const was = centreOf(before.project);
        const op = opOf(before.project);
        for (const command of [
          translateFeatures(['snap'], delta),
          moveFeaturesBy(['snap'], delta),
        ]) {
          expect(transformRefusal(before.project, ['snap'], MatOps.fromTranslation(delta))).toBe(
            null,
          );
          const after = run(before, command).project;
          const went = Vec2Ops.sub(centreOf(after), was);
          expect(Vec2Ops.dist(went, delta)).toBeLessThan(UNSEEN);
          expect(opOf(after)).toMatchObject({ edge: op.edge, along: { from: op.along.from } });
        }
      }),
    );
  });

  it('is (3, −2) mm further, in its own distances, and undo puts the project back', () => {
    const store = new DocumentStore(
      flap(addFeature('flap', snapAt('snap', 'outline', place(0, 12, fromSide('before', 20))))),
    );
    const before = store.getState().document.project;
    store.dispatch(translateFeatures(['snap'], at(3, -2)));
    expect(opOf(store.getState().document.project)).toEqual(place(0, 9, fromSide('before', 18)));
    store.undo();
    expect(store.getState().document.project).toBe(before);
    expect(translateFeatures(['snap'], at(0, 0)).apply({ project: before }).project).toBe(before);
  });

  it('is where its left and bottom are typed', () => {
    const before = flap(addFeature('flap', snapAt('snap', 'outline', place(0, 12))));
    expect(moveRefusal(before.project, ['snap'])).toBeNull();
    const after = run(
      before,
      placeFeatures(['snap'], 'x', 40),
      placeFeatures(['snap'], 'y', 5),
    ).project;
    expect(centreOf(after)).toEqual(near(at(42, 7)));
    expect(opOf(after).edge).toBe(0);
  });

  it('keeps its edge past the end of it, and off the leather, where Problems says so', () => {
    const before = flap(addFeature('flap', snapAt('snap', 'outline', place(0, 12))));
    const past = run(before, translateFeatures(['snap'], at(-70, 45))).project;
    expect(opOf(past)).toEqual(place(0, 82, middle(45)));
    const off = run(before, translateFeatures(['snap'], at(20, 0))).project;
    expect(opOf(off)).toEqual(place(0, -8, middle(0)));
    expect(codesOf(past)).toEqual(['OUTSIDE_PART']);
    expect(codesOf(off)).toEqual(['OUTSIDE_PART']);
  });

  it('goes with its outline once, however much else is picked with it', () => {
    const before = flap(
      addFeature('flap', snapAt('snap', 'outline', place(0, 12, middle(5)))),
      addHardwareHole('flap', 'free', at(20, 20), 2),
    );
    for (const picked of [['outline'], ['outline', 'snap'], ['outline', 'snap', 'free']]) {
      const after = run(before, translateFeatures(picked, at(3, -2))).project;
      expect(centreOf(after)).toEqual(near(at(91, 33)));
      expect(featureIn(after, 'snap')).toBe(featureIn(before.project, 'snap'));
    }
    // With what it does not follow, it goes by itself, as that does.
    const both = run(before, translateFeatures(['snap', 'free'], at(3, -2))).project;
    expect(centreOf(both)).toEqual(near(at(91, 33)));
    expect(centreOf(both, 'free')).toEqual(near(at(23, 18)));
    expect(opOf(both)).toEqual(place(0, 9, middle(3)));
  });

  it('goes with the stitching its outline grows from', () => {
    const before = run(
      emptyDocument('doc'),
      addAllowancePart('flap', 'stitch', 'grown', {
        kind: 'shape',
        shape: rectShape(at(0, 0), 100, 60),
      }),
      addFeature('flap', snapAt('snap', 'grown', place(0, 12))),
    );
    const was = centreOf(before.project);
    const after = run(before, translateFeatures(['stitch', 'snap'], at(3, -2))).project;
    expect(centreOf(after)).toEqual(near(at(was.x + 3, was.y - 2)));
    expect(featureIn(after, 'snap')).toBe(featureIn(before.project, 'snap'));
  });

  it('lines up with another hole, and is moved to equal gaps', () => {
    const before = flap(
      addFeature('flap', snapAt('snap', 'outline', place(0, 12, middle(5)))),
      addHardwareHole('flap', 'low', at(20, 10), 2),
      addHardwareHole('flap', 'high', at(60, 50), 2),
    );
    const level = run(before, arrangeFeatures(['snap', 'low'], 'y', 'min')).project;
    expect(centreOf(level)).toEqual(near(at(88, 10)));
    expect(opOf(level)).toEqual(place(0, 12, middle(-20)));
    const spread = run(before, arrangeFeatures(['snap', 'low', 'high'], 'y', 'distribute'));
    expect(centreOf(spread.project)).toEqual(near(at(88, 30)));
  });

  it('is turned, resized and turned over as a hole of its own is', () => {
    const before = flap(
      addFeature('flap', snapAt('snap', 'outline', place(0, 12))),
      addHardwareHole('flap', 'free', at(88, 30), 2),
    );
    const about = at(10, 10);
    const edits: Command[] = [
      transformFeatures(['snap', 'free'], MatOps.fromRotationAround(about, 0.4)),
      scaleFeatures(['snap', 'free'], { pivot: about, factors: at(1.5, 1.5) }),
    ];
    for (const edit of edits) {
      const after = run(before, edit).project;
      expect(Vec2Ops.dist(centreOf(after), centreOf(after, 'free'))).toBeLessThan(UNSEEN);
      expect(PathOps.length(pathOf(after, 'snap'))).toBeCloseTo(
        PathOps.length(pathOf(after, 'free')),
        4,
      );
    }
    const wide = run(before, edits[1]!).project;
    expect(opOf(wide).radiusMm).toBe(3);
    expect(featureIn(wide, 'snap')?.name).toBe('Snap 6 mm');

    // An oval hole there is none of, as for a free one.
    const uneven = { pivot: about, factors: at(2, 1) };
    expect(scaleRefusal(before.project, ['snap'], uneven)).toEqual(
      scaleRefusal(before.project, ['free'], uneven),
    );
    expect(scaleFeatures(['snap'], uneven).apply(before)).toBe(before);
    // Turned over or about its own middle, it is where it was: no step.
    expect(flipFeatures(['snap'], 'horizontal').apply(before)).toBe(before);
  });

  it('is not moved while it is locked, or has no place', () => {
    const locked = flap(
      addFeature('flap', snapAt('snap', 'outline', place(0, 12))),
      setFeatureLocked(['snap'], true),
    );
    expect(moveRefusal(locked.project, ['snap'])?.code).toBe('FEATURE_LOCKED');
    expect(translateFeatures(['snap'], at(1, 0)).apply(locked)).toBe(locked);
    const open = flap(
      addFeature('flap', snapAt('snap', 'outline', place(0, 12))),
      setFeatureLocked(['outline'], true),
    );
    expect(opOf(run(open, translateFeatures(['snap'], at(1, 0))).project).insetMm).toBe(11);

    const lost = flap(addFeature('flap', snapAt('snap', 'outline', place(7, 12))));
    expect(moveRefusal(lost.project, ['snap'])).toMatchObject({
      code: 'HOLE_NOT_PLACED',
      facts: { edge: 7 },
    });
    expect(translateFeatures(['snap'], at(1, 0)).apply(lost)).toBe(lost);
  });

  it('takes its counterpart the other way, and is not moved by it', () => {
    const upright = {
      kind: 'path',
      path: polyline([at(50, 0), at(50, 60)], false),
    } as const;
    const pair = flap(
      addFeature('flap', snapAt('snap', 'outline', place(0, 12))),
      addFoldLine('flap', 'fold', upright),
      mirrorAcrossFold(['snap'], ['pair'], 'fold'),
    );
    const after = run(pair, translateFeatures(['snap'], at(3, -2))).project;
    expect(centreOf(after, 'pair')).toEqual(near(at(9, 28)));
    expect(moveRefusal(pair.project, ['pair'])?.code).toBe('MIRROR_PLACED_BY_FOLD');
    const both = run(pair, translateFeatures(['snap', 'pair'], at(3, -2))).project;
    expect(both).toEqual(after);
  });
});

/** A line to fold or to mirror about, through a point and as steep as said. */
const upright = (x: number, lean = 0) =>
  ({ kind: 'path', path: polyline([at(x - lean, 0), at(x + lean, 60)], false) }) as const;

/**
 * Pieces that carry one another every way there is: a front with a fold and a
 * window, the window's mirror across the fold, and that one's; a piece grown
 * from its stitching; and the mirror of each, one of them mirrored again.
 */
const carriers = (lean: number, turnedRad: number): Document =>
  run(
    flap(
      addFoldLine('flap', 'fold', upright(50, lean)),
      addCutOut('flap', 'window', { kind: 'shape', shape: rectShape(at(10, 20), 25, 15) }),
      mirrorAcrossFold(['window'], ['pair'], 'fold'),
    ),
    addAllowancePart('pocket', 'stitch', 'grown', {
      kind: 'shape',
      shape: { ...rectShape(at(0, 100), 80, 40), rotation: turnedRad },
    }),
    mirrorFeatures(['outline'], ['back'], { origin: at(110, 0), angleRad: 1.5 + lean / 40 }, [
      'back-part',
    ]),
    mirrorFeatures(['grown'], ['lining'], { origin: at(0, 80), angleRad: turnedRad }, [
      'lining-part',
    ]),
    mirrorFeatures(['back'], ['third'], { origin: at(240, 0), angleRad: Math.PI / 2 }, [
      'third-part',
    ]),
  );

/** What a hole can be kept from in `carriers`, the piece it is in, and what it is drawn from. */
const CONTOURS = [
  ['outline', 'flap', 'outline'],
  ['window', 'flap', 'window'],
  ['pair', 'flap', 'window'],
  ['grown', 'pocket', 'stitch'],
  ['back', 'back-part', 'outline'],
  ['lining', 'lining-part', 'stitch'],
  ['third', 'third-part', 'outline'],
] as const;

const HOLES = CONTOURS.map(([contour]) => `on-${contour}`);

const arbCarriers = fc
  .record({
    lean: mm(-20, 20),
    turnedRad: fc.double({ min: -4, max: 4, noNaN: true }),
    places: fc.tuple(...CONTOURS.map(() => arbPlace)),
  })
  .map(({ lean, turnedRad, places }) =>
    run(
      carriers(lean, turnedRad),
      ...CONTOURS.map(([contour, part], i) =>
        addFeature(part, snapAt(`on-${contour}`, contour, places[i]!)),
      ),
    ),
  );

const arbPicked = fc.subarray(
  [...CONTOURS.map(([contour]) => contour), 'fold', 'stitch', ...HOLES],
  {
    minLength: 1,
  },
);

/** A gesture that keeps every size, and what says why it would refuse. */
interface Gesture {
  /** What a failure prints. */
  readonly is: string;
  readonly command: Command;
  readonly refusal: (project: Project) => unknown;
  /** As near as two holes can be told to land: a step read off the board is on the grid, either side. */
  readonly within: Mm;
  /** Moves the very features it is given, where the others take a piece whole (Q30). */
  readonly isBare?: true;
}

const arbGesture = (ids: readonly string[]): fc.Arbitrary<Gesture> => {
  const byMatrix = (matrix: Mat2x3): Gesture => ({
    is: JSON.stringify(matrix),
    command: transformFeatures(ids, matrix),
    refusal: (project: Project) => transformRefusal(project, ids, matrix),
    within: UNSEEN,
    isBare: true,
  });
  const axis = fc.constantFrom('x' as const, 'y' as const);
  return fc.oneof(
    arbDelta.map((delta) => byMatrix(MatOps.fromTranslation(delta))),
    fc
      .tuple(arbPoint, fc.double({ min: -4, max: 4, noNaN: true }))
      .map(([about, rad]) => byMatrix(MatOps.fromRotationAround(about, rad))),
    arbDelta.map((delta) => ({
      is: `by ${JSON.stringify(delta)}`,
      command: moveFeaturesBy(ids, delta),
      refusal: (project: Project) => moveRefusal(project, ids),
      within: UNSEEN,
    })),
    fc.tuple(axis, mm(-60, 200)).map(([along, to]) => ({
      is: `${along} to ${String(to)}`,
      command: placeFeatures(ids, along, to),
      refusal: (project: Project) => moveRefusal(project, ids),
      within: QUANTUM_MM + UNSEEN,
    })),
    fc.constantFrom('horizontal' as const, 'vertical' as const).map((way) => ({
      is: way,
      command: flipFeatures(ids, way),
      refusal: (project: Project) => flipRefusal(project, ids, way),
      within: UNSEEN,
    })),
    fc
      .tuple(
        axis,
        fc.constantFrom('min' as const, 'centre' as const, 'max' as const, 'distribute' as const),
      )
      .map(([along, mode]) => ({
        is: `${along} ${mode}`,
        command: arrangeFeatures(ids, along, mode),
        refusal: (project: Project) => arrangementRefusal(project, ids, along, mode),
        within: QUANTUM_MM + UNSEEN,
      })),
  );
};

describe('a hole kept from an edge, moved with what carries its outline', () => {
  it('lands where a free one would, whatever is picked with it, or neither moves', () => {
    const arbMove = arbPicked.chain((ids) => fc.tuple(fc.constant(ids), arbGesture(ids)));
    fc.assert(
      fc.property(arbCarriers, arbMove, (kept, [ids, { command, refusal, within, isBare }]) => {
        const free = run(kept, ...HOLES.map((id) => placeHardwareFreely(id)));
        const [after, twins] = [run(kept, command).project, run(free, command).project];
        const picked = new Set(isBare ? ids : pieceScope(kept.project, ids).features);
        // Refused for the same reason, before it is tried.
        expect(refusal(kept.project)).toEqual(refusal(free.project));
        for (const id of HOLES) {
          const { edge: _, ...distances } = opOf(after, id);
          if (picked.has(id)) {
            expect(Vec2Ops.dist(centreOf(after, id), centreOf(twins, id))).toBeLessThan(within);
          } else {
            // Not asked to move, it is as far in as it was.
            expect(distances.insetMm).toBe(opOf(kept.project, id).insetMm);
          }
        }
      }),
    );
  });

  it('keeps its distances through a new size of what its outline is drawn from', () => {
    const arbFactor = mm(0.4, 2.5);
    fc.assert(
      fc.property(
        arbCarriers,
        arbPicked,
        arbPoint,
        fc.oneof(
          arbFactor.map((by) => at(by, by)),
          fc.tuple(arbFactor, arbFactor).map((by) => at(...by)),
        ),
        (kept, ids, pivot, factors) => {
          const free = run(kept, ...HOLES.map((id) => placeHardwareFreely(id)));
          const scaling = { pivot, factors };
          const scale = scaleFeatures(ids, scaling);
          const [after, twins] = [run(kept, scale), run(free, scale).project];
          // A hole a stretch would make oval refuses it, as a free one does.
          fc.pre(after !== kept || scaleRefusal(kept.project, ids, scaling) === null);
          const picked = new Set(pieceScope(kept.project, ids).features);
          for (const [contour, , from] of CONTOURS) {
            const id = `on-${contour}`;
            if (!picked.has(id) || picked.has(from)) {
              expect(opOf(after.project, id)).toEqual(opOf(kept.project, id));
            } else {
              expect(Vec2Ops.dist(centreOf(after.project, id), centreOf(twins, id))).toBeLessThan(
                UNSEEN,
              );
            }
          }
        },
      ),
    );
  });

  it('goes 3 mm with the fold that takes its window 6, not 9', () => {
    const before = flap(
      addFoldLine('flap', 'fold', upright(50)),
      addCutOut('flap', 'window', { kind: 'shape', shape: rectShape(at(10, 20), 20, 20) }),
      mirrorAcrossFold(['window'], ['pair'], 'fold'),
      addFeature('flap', snapAt('snap', 'pair', place(0, 5))),
    );
    const was = centreOf(before.project);
    const after = run(before, translateFeatures(['fold', 'snap'], at(3, 0))).project;
    expect(centreOf(after)).toEqual(near(at(was.x + 3, was.y)));
  });

  it('is not moved off an outline its fold no longer opens, which says why', () => {
    const opened = flap(
      addPart(rectanglePart('lining', 'lining-cut', 'Lining', rectShape(at(0, 100), 90, 60))),
      setPartThickness('flap', 2),
      setPartThickness('lining', 1),
      addFoldLine('flap', 'fold', upright(50)),
      setFoldNesting('fold', { layer: 'outer', otherPartId: 'lining', betweenMm: 0 }),
      addFoldAllowance('fold'),
      addFeature('flap', snapAt('snap', 'outline', place(1, 10, fromSide('before', 20)))),
    );
    expect(boxOf(opened.project, 'outline').maxX).toBeGreaterThan(101);
    const was = centreOf(opened.project);
    const after = run(opened, translateFeatures(['fold', 'snap'], at(3, -2))).project;
    expect(centreOf(after)).toEqual(near(at(was.x + 3, was.y - 2)));

    const off = MatOps.fromTranslation(at(80, 0));
    expect(transformRefusal(opened.project, ['fold'], off)).toBeNull();
    expect(transformRefusal(opened.project, ['fold', 'snap'], off)?.code).toBe('SOURCE_FAILED');
    expect(translateFeatures(['fold', 'snap'], at(80, 0)).apply(opened)).toBe(opened);
  });

  it('does not hold up what its outline follows while it has no place itself', () => {
    const before = flap(
      addFoldLine('flap', 'fold', upright(50)),
      addCutOut('flap', 'window', { kind: 'shape', shape: rectShape(at(10, 20), 20, 20) }),
      mirrorAcrossFold(['window'], ['pair'], 'fold'),
      addFeature('flap', snapAt('snap', 'pair', place(7, 5))),
    );
    for (const picked of [
      ['fold', 'snap'],
      ['window', 'snap'],
    ]) {
      const after = run(before, translateFeatures(picked, at(3, 0))).project;
      expect(after).not.toBe(before.project);
      expect(featureIn(after, 'snap')).toBe(featureIn(before.project, 'snap'));
    }
    const flat = { pivot: at(0, 0), factors: at(0, 1) };
    expect(scaleRefusal(before.project, ['fold', 'snap'], flat)).toBeNull();
  });

  it('is lined up once, where the other piece carries its own', () => {
    const before = run(
      flap(
        mirrorFeatures(['outline'], ['back'], { origin: at(110, 0), angleRad: Math.PI / 2 }, [
          'back-part',
        ]),
      ),
      addHardwareHole('back-part', 'snap', at(150, 30), 2, 'snap'),
      placeHardwareFromEdge('snap'),
    );
    expect(opOf(before.project).insetMm).toBe(30);
    const x = (mode: 'min' | 'centre' | 'max') =>
      centreOf(run(before, arrangeFeatures(['outline', 'snap'], 'x', mode)).project).x;
    expect([x('min'), x('centre'), x('max')]).toEqual(
      [2, 76, 150].map((v) => expect.closeTo(v, 5)),
    );
  });
});

describe('the distances a hole has from another edge, or from the middle or a side', () => {
  const holeIn = (project: Project) => featureIn(project, 'snap') as HoleFromEdge;

  it('leave it where it is, whichever is chosen after whichever', () => {
    const arbChoice = fc.tuple(
      fc.integer({ min: 0, max: 3 }),
      fc.constantFrom('middle' as const, 'before' as const, 'after' as const),
    );
    fc.assert(
      fc.property(
        arbKept,
        fc.array(arbChoice, { minLength: 1, maxLength: 4 }),
        (before, chosen) => {
          const was = centreOf(before.project);
          let after = before;
          for (const [edge, way] of chosen) {
            const op = distancesFrom(after.project, holeIn(after.project), edge, [way])!;
            expect(op.edge).toBe(edge);
            expect(wayAlong(op)).toBe(way);
            after = run(after, setDerivation('snap', op));
            expect(opOf(after.project)).toEqual(op);
          }
          expect(Vec2Ops.dist(centreOf(after.project), was)).toBeLessThan(chosen.length * UNSEEN);
        },
      ),
    );
  });

  it('are offered for every straight edge, and the first way there is of measuring from it', () => {
    const { project } = flap(
      setShape('outline', { ...rectShape(at(0, 0), 100, 60), radii: ROUND_RIGHT }),
      addFeature('flap', snapAt('snap', 'outline', place(1, 12))),
    );
    // The right side is used up by its roundings.
    const { corners, edges } = edgesToKeepFrom(project, holeIn(project));
    expect(corners).toBe(4);
    expect(edges.map(({ edge }) => edge)).toEqual([1, 2, 3]);
    expect(distancesFrom(project, holeIn(project), 0, ['middle', 'before', 'after'])).toBeNull();
    expect(distancesFrom(project, holeIn(project), 2, ['after', 'middle'])).toEqual(
      place(2, 50, fromSide('after', 48)),
    );
  });

  it('are the ones it has, from what is chosen, for a hole that has no place', () => {
    const lost = (along: FromEdge['along']) =>
      flap(addFeature('flap', snapAt('snap', 'outline', place(7, 12, along)))).project;
    const from = (project: Project, way: 'middle' | 'before') =>
      distancesFrom(project, holeIn(project), 1, [way]);
    expect(from(lost(middle(5)), 'middle')).toEqual(place(1, 12, middle(5)));
    expect(from(lost(middle(5)), 'before')).toEqual(place(1, 12, fromSide('before', 12)));
    expect(from(lost(fromSide('before', 20)), 'before')).toEqual(
      place(1, 12, fromSide('before', 20)),
    );
    expect(from(lost(fromSide('before', 20)), 'middle')).toEqual(place(1, 12, middle(0)));
  });
});

describe('a hole made to follow another outline', () => {
  const window = { kind: 'shape', shape: rectShape(at(30, 20), 20, 10) } as const;
  const round = { kind: 'shape', shape: circleShape(at(20, 40), 6) } as const;

  it('stays where it is, from the nearest edge of that one', () => {
    const before = flap(
      addFeature('flap', snapAt('snap', 'outline', place(0, 12))),
      addCutOut('flap', 'window', window),
    );
    const after = run(before, setSource('snap', 'window')).project;
    expect(centreOf(after)).toEqual(near(at(88, 30)));
    expect(featureIn(after, 'snap')?.source).toMatchObject({ sourceId: 'window' });
    expect(opOf(after)).toEqual(place(0, 38, middle(5)));
  });

  it('keeps its distances where it had no place to stay at', () => {
    const before = flap(
      addFeature('flap', snapAt('snap', 'outline', place(7, 12))),
      addCutOut('flap', 'window', window),
    );
    const after = run(before, setSource('snap', 'window')).project;
    expect(opOf(after)).toEqual(place(7, 12));
  });

  it('is refused one with no straight edge, and says so', () => {
    const before = flap(
      addFeature('flap', snapAt('snap', 'outline', place(0, 12))),
      addCutOut('flap', 'round', round),
    );
    expect(setSourceRefusal(before.project, 'snap', 'round')?.code).toBe('NO_STRAIGHT_EDGE');
    expect(setSource('snap', 'round').apply(before)).toBe(before);
    expect(setSourceRefusal(before.project, 'snap', 'outline')).toBeNull();
    expect(setSourceRefusal(before.project, 'snap', 'snap')?.code).toBe('FOLLOWS_ITSELF');
  });
});

it('follows the edge of its own piece once that is copied, not the original’s', () => {
  const before = flap(
    freeSnap(88, 30),
    placeHardwareFromEdge('snap'),
    duplicatePart('flap', 'flap-2', ['outline-2', 'snap-2']),
  );
  const copyAt = centreOf(before.project, 'snap-2');
  const outline = featureIn(before.project, 'outline-2') as CutContour;
  if (outline.source.kind !== 'shape' || outline.source.shape.type !== 'rect') throw new Error('?');
  const wider = { ...outline.source.shape, width: 140 };
  const after = run(before, setShape('outline-2', wider)).project;
  expect(centreOf(after, 'snap-2')).toEqual(near(at(copyAt.x + 40, copyAt.y)));
  expect(centreOf(after)).toEqual(near(at(88, 30)));
  const dragged = run(before, translateFeatures(['snap-2'], at(3, -2))).project;
  expect(opOf(dragged, 'snap-2')).toEqual(place(0, 9, middle(-2)));
  expect(featureIn(dragged, 'snap')).toBe(featureIn(before.project, 'snap'));
});

it('is measured on the outline as the board draws it, to the last decimal a file keeps', () => {
  // The numbers `measureOnEdge` gives for where the hole is are the ones it has.
  fc.assert(
    fc.property(arbRect, arbPoint, (shape, point) => {
      const { project } = run(
        flap(setShape('outline', shape), freeSnap(point.x, point.y)),
        placeHardwareFromEdge('snap'),
      );
      const op = opOf(project);
      const entry = evaluate(project).parts[0]!.features[0]!;
      if (!entry.ok) throw new Error(entry.problem.code);
      const again = measureOnEdge(
        { path: entry.path, anchors: entry.anchors, role: 'outer' },
        op.edge,
        'middle',
        centreOf(project),
        2,
      )!;
      expect(Math.abs(again.insetMm - op.insetMm)).toBeLessThan(FILE_STEP + EPS_LENGTH);
    }),
  );
});
