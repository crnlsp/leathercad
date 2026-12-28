import { EPS_LENGTH } from '@leathercad/core';
import {
  cornerDistances,
  evaluate,
  productionSummary,
  type CutContour,
  type Feature,
  type FromEdge,
  type Problem,
  type Project,
} from '@leathercad/domain';
import { MatOps, PathOps, Vec2Ops, polyline, type Vec2 } from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { arrangeFeatures, arrangementRefusal, moveFeaturesBy, placeFeatures } from './arrange.js';
import {
  addCutOut,
  addFeature,
  addFoldLine,
  addMeasurement,
  addPart,
  circleShape,
  convertToPath,
  convertToPathRefusal,
  deleteFeatures,
  duplicatePart,
  emptyDocument,
  flipFeatures,
  mirrorAcrossFold,
  mirrorAxisFor,
  mirrorFeatures,
  planDelete,
  rectShape,
  rectanglePart,
  scaleFeatures,
  scaleRefusal,
  setCountedElsewhere,
  setDerivation,
  setFastener,
  setHardwareType,
  setShape,
  setSource,
  transformFeatures,
  transformRefusal,
  translateFeatures,
} from './commands.js';
import type { Command, Document } from './document.js';
import { editPathPoint, pathPointRefusal } from './pathPoints.js';
import { copyFeatures, copyPieces, pasteFeatures, pastePieces } from './pieces.js';
import { fromSide, middle, place, snapAt } from '../test/edges.js';
import { featureIn, pathOf, run } from '../test/reading.js';

/**
 * What every edit that exists today does to a hole placed from an edge (9.24a).
 *
 * A file may hold one before any field makes one (9.24b), so each has a result
 * that is safe: it stays from the same edge, it becomes a hole of its own where
 * it was, or the edit says why it will not. Never a hole at another edge.
 *
 * A rectangle's edges are numbered from the corner each starts at: 0 up the
 * right side, 1 back along the top, 2 down the left, 3 along the bottom.
 */

/** A 100 × 60 flap at the origin, with a snap placed from one of its edges. */
const flap = (op: FromEdge, ...more: Command[]): Document =>
  run(
    emptyDocument('doc'),
    addPart(rectanglePart('flap', 'outline', 'Flap', rectShape({ x: 0, y: 0 }, 100, 60))),
    addFeature('flap', snapAt('snap', 'outline', op)),
    ...more,
  );

/** The same flap drawn as a path, point by point from `points`. */
function drawnFlap(op: FromEdge, points: readonly Vec2[]): Document {
  const outline: CutContour = {
    id: 'outline',
    name: 'Outline',
    visible: true,
    locked: false,
    kind: 'cut-contour',
    role: 'outer',
    source: { kind: 'path', path: polyline(points, true) },
  };
  return run(
    emptyDocument('doc'),
    addPart({
      id: 'flap',
      name: 'Flap',
      quantity: 1,
      features: [outline, snapAt('snap', 'outline', op)],
    }),
  );
}

/** Anticlockwise from the bottom left, so its edges are numbered as the rectangle's are. */
const SQUARE = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 60 },
  { x: 0, y: 60 },
];

function centreOf(project: Project, id = 'snap'): Vec2 {
  const [arc] = pathOf(project, id).segments;
  if (arc?.kind !== 'arc') throw new Error(`${id} is not round`);
  return arc.centre;
}

const near = ({ x, y }: Vec2) => ({ x: expect.closeTo(x, 6), y: expect.closeTo(y, 6) });

function opOf(project: Project, id = 'snap'): FromEdge {
  const source = featureIn(project, id)?.source;
  if (source?.kind !== 'derived' || source.op.type !== 'from-edge') {
    throw new Error(`${id} is not placed from an edge`);
  }
  return source.op;
}

function problemOf(project: Project, id = 'snap'): Problem | null {
  const entry = evaluate(project)
    .parts.flatMap((part) => part.features)
    .find((each) => each.feature.id === id);
  return entry === undefined || entry.ok ? null : entry.problem;
}

describe('a hole placed from an edge, when its piece is edited', () => {
  it('stays as far in when the outline is typed another size', () => {
    const before = flap(place(0, 12, fromSide('before', 20)));
    const wider = run(before, setShape('outline', rectShape({ x: 0, y: 0 }, 140, 90)));
    expect(centreOf(wider.project)).toEqual(near({ x: 128, y: 20 }));
    expect(featureIn(wider.project, 'snap')).toBe(featureIn(before.project, 'snap'));
  });

  it('goes with its piece, moved, turned and scaled, and stays as far in', () => {
    const before = flap(place(0, 12));
    const moved = run(before, translateFeatures(['outline'], { x: 30, y: 5 }));
    expect(centreOf(moved.project)).toEqual(near({ x: 118, y: 35 }));

    const quarter = MatOps.fromRotationAround({ x: 0, y: 0 }, Math.PI / 2);
    const turned = run(before, transformFeatures(['outline', 'snap'], quarter));
    expect(centreOf(turned.project)).toEqual(near({ x: -30, y: 88 }));

    const scaling = { pivot: { x: 0, y: 0 }, factors: { x: 1.5, y: 2 } };
    const scaled = run(before, scaleFeatures(['outline'], scaling));
    expect(centreOf(scaled.project)).toEqual(near({ x: 138, y: 60 }));
    expect(opOf(scaled.project)).toEqual(place(0, 12));
  });

  it('is not dragged, nudged, turned, scaled or aligned off its edge by itself', () => {
    const before = flap(
      place(0, 12),
      addCutOut('flap', 'slot', { kind: 'shape', shape: circleShape({ x: 20, y: 20 }, 5) }),
    );
    const nudge = { x: 0.1, y: 0 };
    expect(transformRefusal(before.project, ['snap'], MatOps.fromTranslation(nudge))?.code).toBe(
      'DERIVED_MOVED_ALONE',
    );
    expect(arrangementRefusal(before.project, ['snap', 'slot'], 'x', 'min')).toMatchObject({
      kind: 'transform',
      problem: { code: 'DERIVED_MOVED_ALONE' },
    });
    const refused: Command[] = [
      translateFeatures(['snap'], nudge),
      moveFeaturesBy(['snap'], nudge),
      placeFeatures(['snap'], 'x', 10),
      transformFeatures(['snap'], MatOps.fromRotationAround({ x: 0, y: 0 }, 1)),
      scaleFeatures(['snap'], { pivot: { x: 0, y: 0 }, factors: { x: 2, y: 2 } }),
      flipFeatures(['snap'], 'horizontal'),
      arrangeFeatures(['snap', 'slot'], 'x', 'min'),
      setShape('snap', circleShape({ x: 1, y: 1 }, 2)),
      convertToPath('snap'),
    ];
    for (const command of refused) expect(command.apply(before)).toBe(before);
    expect(convertToPathRefusal(before.project, 'snap')).not.toBeNull();
  });

  it('is named for its size and its hardware, as any hole is', () => {
    const before = flap(place(0, 12));
    const named = (...commands: Command[]) =>
      featureIn(run(before, ...commands).project, 'snap')?.name;
    expect(named(setDerivation('snap', { ...place(0, 12), radiusMm: 2.5 }))).toBe('Snap 5 mm');
    expect(named(setHardwareType('snap', 'rivet'))).toBe('Rivet 4 mm');
    expect(named(setFastener('snap', { name: 'Line 24 snap', widthMm: 14.3 }))).toBe(
      'Line 24 snap',
    );
  });

  it('is not made too wide for the fastener it says it is for', () => {
    const before = flap(place(0, 12));
    const wide = { ...opOf(before.project), radiusMm: 9 };
    expect(opOf(run(before, setDerivation('snap', wide)).project).radiusMm).toBe(9);

    const fastener = { name: 'Line 24 snap', widthMm: 14.3 };
    const said = run(
      emptyDocument('doc'),
      addPart(rectanglePart('flap', 'outline', 'Flap', rectShape({ x: 0, y: 0 }, 100, 60))),
      addFeature('flap', { ...snapAt('snap', 'outline', place(0, 12)), fastener }),
    );
    expect(setDerivation('snap', wide).apply(said)).toBe(said);
  });
});

/** Any place on any upright or turned flap, whatever its corners. */
const places = fc.record({
  edge: fc.integer({ min: 0, max: 3 }),
  insetMm: fc.double({ min: 0, max: 20, noNaN: true }),
  along: fc.oneof(
    fc.double({ min: -20, max: 20, noNaN: true }).map(middle),
    fc
      .tuple(
        fc.constantFrom('before' as const, 'after' as const),
        fc.double({ min: 0, max: 20, noNaN: true }),
      )
      .map(([side, insetMm]) => fromSide(side, insetMm)),
  ),
});
const radius = fc.double({ min: 0, max: 15, noNaN: true });

describe('a hole placed from an edge, when its piece is turned over', () => {
  it('stays at the same place on the leather', () => {
    fc.assert(
      fc.property(
        places,
        fc.record({ bottomLeft: radius, bottomRight: radius, topLeft: radius, topRight: radius }),
        fc.double({ min: -4, max: 4, noNaN: true }),
        fc.constantFrom('horizontal' as const, 'vertical' as const),
        fc.boolean(),
        ({ edge, insetMm, along }, radii, rotation, axis, asPath) => {
          const shape = { ...rectShape({ x: 0, y: 0 }, 100, 60), radii, rotation };
          const drawn = flap(place(edge, insetMm, along), setShape('outline', shape));
          const before = asPath ? run(drawn, convertToPath('outline')) : drawn;
          const box = PathOps.bbox(pathOf(before.project, 'outline'))!;
          const about = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };

          const was = centreOf(before.project);
          const flipped = run(before, flipFeatures(['outline'], axis)).project;
          const expected =
            axis === 'horizontal'
              ? { x: 2 * about.x - was.x, y: was.y }
              : { x: was.x, y: 2 * about.y - was.y };
          expect(Vec2Ops.dist(centreOf(flipped), expected)).toBeLessThan(EPS_LENGTH);
        },
      ),
    );
  });

  it('is measured from the edge it was, which a rectangle numbers anew', () => {
    const before = flap(place(0, 12, fromSide('before', 20)));
    const across = run(before, flipFeatures(['outline'], 'horizontal')).project;
    expect(centreOf(across)).toEqual(near({ x: 12, y: 20 }));
    expect(opOf(across)).toEqual(place(2, 12, fromSide('after', 20)));

    const over = run(before, flipFeatures(['outline'], 'vertical')).project;
    expect(centreOf(over)).toEqual(near({ x: 88, y: 40 }));
    expect(opOf(over)).toEqual(place(0, 12, fromSide('after', 20)));

    const offCentre = run(flap(place(1, 5, middle(10))), flipFeatures(['outline'], 'horizontal'));
    expect(opOf(offCentre.project)).toEqual(place(1, 5, middle(-10)));
  });

  it('is on the same edge again after two flips, and stored as it was', () => {
    const before = flap(place(3, 8, fromSide('after', 15)));
    const twice = run(
      before,
      flipFeatures(['outline'], 'horizontal'),
      flipFeatures(['outline'], 'horizontal'),
    );
    expect(featureIn(twice.project, 'snap')).toEqual(featureIn(before.project, 'snap'));
  });

  it('keeps its place on a counterpart whose original is turned over', () => {
    const before = run(
      flap(place(0, 12)),
      addCutOut('flap', 'window', { kind: 'shape', shape: rectShape({ x: 10, y: 10 }, 20, 10) }),
      addFoldLine('flap', 'fold', {
        kind: 'path',
        path: polyline(
          [
            { x: 50, y: 0 },
            { x: 50, y: 60 },
          ],
          false,
        ),
      }),
      mirrorAcrossFold(['window'], ['window-m'], 'fold'),
      addFeature('flap', snapAt('by-window', 'window-m', place(0, 4, middle(1)))),
    );
    const was = centreOf(before.project, 'by-window');
    const after = run(before, flipFeatures(['outline'], 'horizontal')).project;
    expect(centreOf(after, 'by-window')).toEqual(near({ x: 100 - was.x, y: was.y }));
  });

  it('is mirrored as any hole is, and its counterpart follows it', () => {
    const before = flap(place(0, 12));
    const axis = mirrorAxisFor(before.project, ['snap'], 'horizontal');
    if (axis === null) throw new Error('nothing to mirror about');
    const after = run(before, mirrorFeatures(['snap'], ['other'], axis));
    expect(centreOf(after.project, 'other')).toEqual(near({ x: 2 * axis.origin.x - 88, y: 30 }));

    const wider = run(after, setShape('outline', rectShape({ x: 0, y: 0 }, 140, 60)));
    expect(centreOf(wider.project, 'other')).toEqual(near({ x: 2 * axis.origin.x - 128, y: 30 }));
  });
});

describe('a hole placed from an edge, when it is copied', () => {
  it('goes with a copy of its piece, from the copy’s own edge', () => {
    const before = flap(place(0, 12));
    const copied = run(before, duplicatePart('flap', 'flap-2', ['outline-2', 'snap-2'])).project;
    expect(featureIn(copied, 'snap-2')?.source).toMatchObject({ sourceId: 'outline-2' });
    expect(opOf(copied, 'snap-2')).toEqual(place(0, 12));

    const { pieces, frozen, dropped } = copyPieces(before.project, ['flap']);
    expect({ frozen, dropped }).toEqual({ frozen: [], dropped: [] });
    const ids = { parts: ['flap-3'], features: ['outline-3', 'snap-3'], seams: [] };
    const pasted = run(before, pastePieces(pieces, ids, null, { x: 0, y: 200 })).project;
    expect(centreOf(pasted, 'snap-3')).toEqual(near({ x: 88, y: 230 }));
    expect(opOf(pasted, 'snap-3')).toEqual(place(0, 12));
  });

  it('is a free hole where it is when its edge is not copied with it', () => {
    const before = flap(place(0, 12));
    const { copied, frozen, dropped } = copyFeatures(before.project, ['snap']);
    expect(copied.features[0]?.source).toEqual({
      kind: 'shape',
      shape: circleShape({ x: 88, y: 30 }, 2),
    });
    expect(frozen).toEqual([{ featureName: 'Snap 4 mm', partName: 'Flap' }]);
    expect(dropped).toEqual([]);

    // Free: it is moved by itself, and typed as any hole is.
    const ids = { features: ['snap-2'], seams: [] };
    const pasted = run(
      before,
      pasteFeatures(copied, ids, 'flap', null),
      translateFeatures(['snap-2'], { x: -10, y: 0 }),
    );
    expect(centreOf(pasted.project, 'snap-2')).toEqual(near({ x: 78, y: 30 }));
    expect(centreOf(pasted.project)).toEqual(near({ x: 88, y: 30 }));
  });
});

describe('a hole placed from an edge, when its outline goes', () => {
  it('is offered to be kept where it is, as a free one', () => {
    const before = flap(place(0, 12));
    expect(planDelete(before.project, ['outline']).dependents).toMatchObject([
      { featureId: 'snap', direct: true, freezable: true, staysIfKept: true },
    ]);
    expect(deleteFeatures(['outline']).apply(before)).toBe(before);

    const kept = run(before, deleteFeatures(['outline'], 'freeze-dependents')).project;
    expect(featureIn(kept, 'snap')).toEqual({
      ...snapAt('snap', 'outline', place(0, 12)),
      source: { kind: 'shape', shape: circleShape({ x: 88, y: 30 }, 2) },
      frozenFrom: 'Outline',
    });
    const gone = run(before, deleteFeatures(['outline'], 'delete-dependents')).project;
    expect(featureIn(gone, 'snap')).toBeUndefined();
  });

  it('goes with it when it has no place to be kept at', () => {
    const before = flap(place(7, 12));
    expect(planDelete(before.project, ['outline']).dependents).toMatchObject([
      { featureId: 'snap', freezable: false, staysIfKept: false },
    ]);
  });

  it('takes the same edge of another outline it is made to follow', () => {
    const window = { kind: 'shape', shape: rectShape({ x: 30, y: 20 }, 20, 10) } as const;
    const before = flap(place(0, 12), addCutOut('flap', 'window', window));
    const after = run(before, setSource('snap', 'window')).project;
    expect(opOf(after)).toEqual(place(0, 12));
    expect(centreOf(after)).toEqual(near({ x: 62, y: 25 }));
  });
});

describe('a hole placed from an edge, when the outline’s points are edited', () => {
  it('a corner added to the outline does not move a hole to another edge without saying so', () => {
    // On another side: the corners after it are numbered anew, and so is the edge.
    const top = drawnFlap(place(1, 10), SQUARE);
    const added = run(
      top,
      editPathPoint({ kind: 'insert', featureId: 'outline', segment: 0, t: 0.5 }),
      editPathPoint({ kind: 'move', featureId: 'outline', vertex: 1, to: { x: 50, y: -8 } }),
    ).project;
    expect(opOf(added).edge).toBe(2);
    expect(centreOf(added)).toEqual(near({ x: 50, y: 50 }));

    // On its own side, which would then be two edges: refused, and said.
    const split = run(
      top,
      editPathPoint({ kind: 'insert', featureId: 'outline', segment: 2, t: 0.5 }),
    );
    expect(centreOf(split.project)).toEqual(near({ x: 50, y: 50 }));
    const bend = { kind: 'move', featureId: 'outline', vertex: 3, to: { x: 50, y: 70 } } as const;
    expect(pathPointRefusal(split.project, bend)).toEqual({
      code: 'EDGE_IN_USE',
      facts: { featureId: 'outline', featureName: 'Outline', usedByName: 'Snap 4 mm' },
    });
    expect(editPathPoint(bend).apply(split)).toBe(split);
  });

  it('stays from its edge when another corner is taken away, and refuses to lose its own', () => {
    const five = [...SQUARE.slice(0, 1), { x: 50, y: -8 }, ...SQUARE.slice(1)];
    const top = drawnFlap(place(2, 10), five);
    const removed = run(top, editPathPoint({ kind: 'remove', featureId: 'outline', vertex: 1 }));
    expect(opOf(removed.project).edge).toBe(1);
    expect(centreOf(removed.project)).toEqual(near({ x: 50, y: 50 }));

    const itsOwn = { kind: 'remove', featureId: 'outline', vertex: 3 } as const;
    expect(pathPointRefusal(top.project, itsOwn)).toMatchObject({
      code: 'CORNER_IN_USE',
      facts: { usedByName: 'Snap 4 mm' },
    });
    expect(editPathPoint(itsOwn).apply(top)).toBe(top);
  });

  it('follows the edge when a corner at the end of it is moved, or rounded', () => {
    const right = drawnFlap(place(0, 12), SQUARE);
    const moved = run(
      right,
      editPathPoint({ kind: 'move', featureId: 'outline', vertex: 2, to: { x: 100, y: 100 } }),
    ).project;
    expect(centreOf(moved)).toEqual(near({ x: 88, y: 50 }));

    const rounded = run(
      right,
      editPathPoint({ kind: 'round', featureId: 'outline', vertex: 2, radiusMm: 15 }),
    ).project;
    expect(centreOf(rounded)).toEqual(near({ x: 88, y: 30 }));
  });

  it('is left as missing as a file says it is', () => {
    const past = drawnFlap(place(9, 12), SQUARE);
    expect(problemOf(past.project)).toMatchObject({
      code: 'HOLE_NOT_PLACED',
      facts: { why: 'missing' },
    });
    const edited = run(past, editPathPoint({ kind: 'remove', featureId: 'outline', vertex: 0 }));
    expect(edited).not.toBe(past);
    expect(featureIn(edited.project, 'snap')).toBe(featureIn(past.project, 'snap'));
  });

  it('is still missing when a corner is added, with the run and the dimension that are', () => {
    // A triangle, which has no edge 3 and no corner 3, until it is given a fourth.
    const corner = (anchor: number) => ({ kind: 'anchor', featureId: 'outline', anchor }) as const;
    const run34 = { kind: 'between', fromAnchor: 3, toAnchor: 4 } as const;
    const before = run(
      drawnFlap(place(3, 12), [SQUARE[0]!, SQUARE[1]!, SQUARE[2]!]),
      addFeature('flap', {
        ...{ id: 'stitch', name: 'Stitch line', visible: true, locked: false },
        kind: 'stitch-line',
        source: {
          kind: 'derived',
          sourceId: 'outline',
          op: { type: 'offset', distanceMm: 3, side: 'inward', run: run34 },
        },
      }),
      addMeasurement('size', 'aligned', corner(0), corner(3)),
    );
    const codes = (project: Project) =>
      ['snap', 'stitch', 'size'].map((id) => problemOf(project, id)?.code);
    const missing = ['HOLE_NOT_PLACED', 'ANCHOR_MISSING', 'ANCHOR_MISSING'];
    expect(codes(before.project)).toEqual(missing);

    const after = run(
      before,
      editPathPoint({ kind: 'insert', featureId: 'outline', segment: 0, t: 0.5 }),
      editPathPoint({ kind: 'move', featureId: 'outline', vertex: 1, to: { x: 50, y: -8 } }),
      editPathPoint({ kind: 'insert', featureId: 'outline', segment: 1, t: 0.5 }),
      editPathPoint({ kind: 'move', featureId: 'outline', vertex: 2, to: { x: 80, y: -9 } }),
    );
    expect(cornerDistances(pathOf(after.project, 'outline'))).toHaveLength(5);
    expect(codes(after.project)).toEqual(missing);
  });

  it('is where it was when its outline becomes a drawn path', () => {
    for (const edge of [0, 1, 2, 3]) {
      const before = flap(place(edge, 7, fromSide('after', 9)));
      const after = run(before, convertToPath('outline')).project;
      expect(centreOf(after)).toEqual(near(centreOf(before.project)));
    }
  });

  it('refuses the conversion of an outline that then shows no corner to measure from', () => {
    const strap = {
      ...rectShape({ x: 0, y: 0 }, 100, 60),
      radii: {
        bottomLeft: 30,
        bottomRight: 30,
        topLeft: 30,
        topRight: 30,
      },
    };
    const before = flap(place(1, 7), setShape('outline', strap));
    expect(centreOf(before.project)).toEqual(near({ x: 50, y: 53 }));
    expect(convertToPathRefusal(before.project, 'outline')).toMatchObject({
      code: 'CORNER_IN_USE',
      facts: { usedByName: 'Snap 4 mm' },
    });
  });

  it('keeps its edge through an uneven scale of a drawn outline', () => {
    const before = drawnFlap(place(1, 10), SQUARE);
    const scaling = { pivot: { x: 0, y: 0 }, factors: { x: 2, y: 1.5 } };
    const after = run(before, scaleFeatures(['outline'], scaling)).project;
    expect(centreOf(after)).toEqual(near({ x: 100, y: 80 }));
  });
});

it('is on its edge still when a scale takes another corner away', () => {
  // Too narrow for its 15 mm rounding, which stretches into a curve that is no corner.
  const before = run(
    drawnFlap(place(3, 12), SQUARE),
    editPathPoint({ kind: 'round', featureId: 'outline', vertex: 2, radiusMm: 15 }),
  );
  const scaling = { pivot: { x: 0, y: 0 }, factors: { x: 0.1, y: 1 } };
  expect(scaleRefusal(before.project, ['outline'], scaling)).toBeNull();
  const after = run(before, scaleFeatures(['outline'], scaling)).project;
  expect(opOf(after).edge).toBe(2);
  expect(centreOf(after)).toEqual(near({ x: 5, y: 12 }));
});

describe('the hardware of a hole placed from an edge (9.3a, 9.38)', () => {
  const LINE_24 = { name: 'Line 24 snap', widthMm: 14.3 };
  /** What it is for: its hardware, and that it is counted with another hole. */
  const SAID = { hardwareType: 'snap', fastener: LINE_24, countedElsewhere: true };
  const say = (id = 'snap') => [setFastener(id, LINE_24), setCountedElsewhere(id, true)];
  const upright = {
    kind: 'path',
    path: polyline(
      [
        { x: 50, y: 0 },
        { x: 50, y: 60 },
      ],
      false,
    ),
  } as const;

  /** What the list to buy from says of the snaps: how many holes, and how many to buy. */
  const bought = (project: Project) =>
    productionSummary(evaluate(project))
      .hardware.filter((line) => line.name === LINE_24.name)
      .map(({ holes, pieces }) => [holes, pieces]);
  const isFree = (project: Project, id: string) =>
    ['shape', 'path'].includes(featureIn(project, id)?.source.kind ?? '');

  it('is kept by every edit that renumbers it, copies it or makes it a hole of its own', () => {
    const before = flap(place(0, 12), ...say());
    const outline = rectShape({ x: 0, y: 0 }, 100, 60);
    const bent = [
      editPathPoint({ kind: 'insert', featureId: 'outline', segment: 0, t: 0.5 }),
      editPathPoint({ kind: 'move', featureId: 'outline', vertex: 1, to: { x: 50, y: -8 } }),
    ];
    // Rounded right down the edge before its own, so that its counterpart drawn
    // shows no corner at one end of it.
    const round = { ...outline, radii: { ...outline.radii, bottomRight: 60 } };
    const across = { origin: { x: 0, y: -10 }, angleRad: 0 };
    const onCounterpart = run(
      emptyDocument('doc'),
      addPart(rectanglePart('flap', 'outline', 'Flap', round)),
      mirrorFeatures(['outline'], ['other'], across, ['piece']),
      addFeature('piece', snapAt('snap', 'other', place(1, 12))),
      ...say(),
    );
    const pastedPiece = (from: Document, id: string) => {
      const { pieces } = copyPieces(from.project, [id]);
      const ids = {
        parts: ['pasted'],
        features: pieces.parts[0]!.features.map((f) => `${f.id}-2`),
        seams: [],
      };
      return pastePieces(pieces, ids, null, { x: 0, y: 200 });
    };
    const pastedAlone = pasteFeatures(
      copyFeatures(before.project, ['snap']).copied,
      { features: ['snap-2'], seams: [] },
      'flap',
      null,
    );

    const free = { outlineDeleted: true, copiedAlone: true, counterpartKept: true, copied: true };
    const routes: Record<string, [Document, string]> = {
      moved: [run(before, translateFeatures(['outline'], { x: 9, y: 4 })), 'snap'],
      turnedOver: [run(before, flipFeatures(['outline'], 'horizontal')), 'snap'],
      drawn: [run(before, convertToPath('outline')), 'snap'],
      renumbered: [run(before, convertToPath('outline'), ...bent), 'snap'],
      piecePasted: [run(before, pastedPiece(before, 'flap')), 'snap-2'],
      duplicated: [run(before, duplicatePart('flap', 'two', ['outline-2', 'snap-2'])), 'snap-2'],
      outlineDeleted: [run(before, deleteFeatures(['outline'], 'freeze-dependents')), 'snap'],
      copiedAlone: [run(before, pastedAlone), 'snap-2'],
      counterpartKept: [
        run(onCounterpart, deleteFeatures(['outline'], 'freeze-dependents')),
        'snap',
      ],
      copied: [run(onCounterpart, pastedPiece(onCounterpart, 'piece')), 'snap-2'],
    };
    for (const [route, [{ project }, id]] of Object.entries(routes)) {
      expect(featureIn(project, id), route).toMatchObject(SAID);
      expect(isFree(project, id), route).toBe(route in free);
    }
    expect(opOf(routes['renumbered']![0].project).edge).toBe(1);
  });

  it('is its counterpart’s too, until that is a hole of its own', () => {
    const pair = flap(
      place(0, 12),
      setFastener('snap', LINE_24),
      addFoldLine('flap', 'fold', upright),
      mirrorAcrossFold(['snap'], ['pair'], 'fold'),
    );
    // One snap through both layers, where the edge has put the hole now: the
    // fold stays in the middle, as the counterpart does on it.
    expect(bought(pair.project)).toEqual([[2, 1]]);
    const wider = run(pair, setShape('outline', rectShape({ x: 0, y: 0 }, 140, 60)));
    expect(centreOf(wider.project)).toEqual(near({ x: 128, y: 30 }));
    expect(centreOf(wider.project, 'pair')).toEqual(near({ x: 12, y: 30 }));
    expect(bought(wider.project)).toEqual([[2, 1]]);

    const ticked = run(wider, setCountedElsewhere('snap', true));
    expect(bought(ticked.project)).toEqual([[2, 0]]);
    expect(featureIn(ticked.project, 'pair')).not.toHaveProperty('countedElsewhere');

    // Its original deleted, or the outline of both, or copied without either.
    const alone = run(ticked, deleteFeatures(['snap'], 'freeze-dependents')).project;
    expect(featureIn(alone, 'pair')).toMatchObject({ source: { kind: 'path' }, ...SAID });
    expect(bought(alone)).toEqual([[1, 0]]);
    const { copied } = copyFeatures(ticked.project, ['pair']);
    expect(copied.features).toMatchObject([{ source: { kind: 'path' }, ...SAID }]);

    const kept = run(ticked, deleteFeatures(['outline'], 'freeze-dependents')).project;
    expect(isFree(kept, 'snap')).toBe(true);
    expect(featureIn(kept, 'pair')?.source).toMatchObject({ sourceId: 'snap' });
    expect(centreOf(kept, 'pair')).toEqual(near({ x: 12, y: 30 }));
  });

  it('is not bought while it has no place, and is again once it has one', () => {
    const lost = flap(place(7, 12), setFastener('snap', LINE_24));
    expect(bought(lost.project)).toEqual([]);
    expect(bought(run(lost, setDerivation('snap', place(0, 12))).project)).toEqual([[1, 1]]);
  });
});

const others = (project: Project): readonly Feature[] =>
  project.parts.flatMap((part) => part.features).filter((f) => f.id !== 'outline');

it('shares what an edit elsewhere does not touch (evaluation keeps what is the same object)', () => {
  const before = drawnFlap(place(0, 12), SQUARE);
  const edit = { kind: 'move', featureId: 'outline', vertex: 0, to: { x: -5, y: 0 } } as const;
  const after = run(before, editPathPoint(edit));
  expect(others(after.project)[0]).toBe(others(before.project)[0]);
});
