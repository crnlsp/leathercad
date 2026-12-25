import { QUANTUM_MM, quantise } from '@leathercad/core';
import {
  evaluate,
  findFeature,
  type Feature,
  type FeatureId,
  type ParametricShape,
} from '@leathercad/domain';
import { MatOps, PathOps, type Path, type Vec2 } from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  addCutOut,
  addFoldLine,
  addHardwareHole,
  addHoleRow,
  addMarkingLine,
  addPart,
  addStitchHoles,
  addStitchLine,
  addTextLabel,
  emptyDocument,
  mirrorAcrossFold,
  rectShape,
  rectanglePart,
  resizeRefusal,
  setFeatureLocked,
  setShape,
} from './commands.js';
import type { Command, Document } from './document.js';
import { DocumentStore } from './store.js';

/**
 * What a new width or height typed for a piece takes with it (9.31). The
 * maintainer's rule: centred folds, slots and holes stay centred.
 */

type Rectangle = Extract<ParametricShape, { type: 'rect' }>;
type Side = 'width' | 'height';

const at = (x: number, y: number): Vec2 => ({ x, y });
const line = (...points: Vec2[]) =>
  ({ kind: 'path', path: PathOps.polyline(points, false) }) as const;

/**
 * A panel at (10, 20), turned as asked, with a fold down its middle and one
 * across it, a slot, a screw and a hole line on the upright middle, and a slot,
 * a screw and a marking that are on neither.
 */
function panel(width: number, height: number, turn = 0): Document {
  const middle = at(10 + width / 2, 20 + height / 2);
  const frame = MatOps.fromRotationAround(middle, turn);
  const put = (x: number, y: number) => MatOps.apply(frame, at(10 + x, 20 + y));
  const slot = (x: number, y: number): Rectangle => {
    const centre = put(x, y);
    return { ...rectShape(at(centre.x - 3, centre.y - 2), 6, 4, 1), rotation: turn };
  };
  const [w, h] = [width / 2, height / 2];
  const commands: Command[] = [
    addPart(
      rectanglePart('p', 'outline', 'Panel', {
        ...rectShape(at(10, 20), width, height, 2),
        rotation: turn,
      }),
    ),
    addStitchLine('p', 'stitch', 'outline', 3),
    addStitchHoles('p', 'holes', 'stitch'),
    addFoldLine('p', 'fold-down', line(put(w, 0), put(w, height))),
    addFoldLine('p', 'fold-across', line(put(0, h), put(width, h))),
    addCutOut('p', 'slot', { kind: 'shape', shape: slot(w, h / 2) }),
    addHardwareHole('p', 'screw', put(w, h / 3), 2),
    mirrorAcrossFold(['screw'], ['screw-m'], 'fold-across'),
    addMarkingLine('p', 'hole-line', line(put(w, h * 1.2), put(w, h * 1.8))),
    addHoleRow('p', 'row', 'hole-line'),
    addCutOut('p', 'slot-off', { kind: 'shape', shape: slot(w - 7, h * 1.4) }),
    addHardwareHole('p', 'screw-off', put(w + 6, h * 0.7), 2),
    addMarkingLine('p', 'mark-off', line(put(4, 5), put(w - 1, 6))),
  ];
  return commands.reduce((document, command) => command.apply(document), emptyDocument('doc'));
}

const ON_THE_MIDDLE = ['fold-down', 'slot', 'screw', 'screw-m', 'hole-line'] as const;
const ON_NEITHER = ['slot-off', 'screw-off', 'mark-off'] as const;
const DRAWN = [...ON_THE_MIDDLE, ...ON_NEITHER, 'fold-across'] as const;

const featureOf = (document: Document, id: FeatureId): Feature =>
  findFeature(document.project, id)!.feature;

function outlineOf(document: Document): Rectangle {
  const { source } = featureOf(document, 'outline');
  if (source.kind !== 'shape' || source.shape.type !== 'rect') throw new Error('not a rectangle');
  return source.shape;
}

const typed = (document: Document, side: Side, mm: number): Document =>
  setShape('outline', { ...outlineOf(document), [side]: mm }).apply(document);

function pathOf(document: Document, id: FeatureId): Path {
  const entry = evaluate(document.project)
    .parts.flatMap((part) => part.features)
    .find((each) => each.feature.id === id);
  if (entry?.ok !== true) throw new Error(`${id} did not resolve`);
  return entry.path;
}

/** Every path the document draws, from one evaluation: what a property that types many sizes can afford. */
function pathsOf(document: Document): ReadonlyMap<FeatureId, Path> {
  const features = evaluate(document.project).parts.flatMap((part) => part.features);
  return new Map(features.flatMap((each) => (each.ok ? [[each.feature.id, each.path]] : [])));
}

/** Where a feature lies on its piece: its box, in the outline's own frame, from the outline's middle. */
function placeOf(document: Document, id: FeatureId, path = pathOf(document, id)) {
  const { origin, width, height, rotation } = outlineOf(document);
  const middle = at(origin.x + width / 2, origin.y + height / 2);
  const flat = MatOps.composeAll(
    MatOps.fromTranslation(at(-middle.x, -middle.y)),
    MatOps.fromRotation(-rotation),
  );
  const box = PathOps.bbox(PathOps.transform(path, flat))!;
  return { ...box, across: (box.minX + box.maxX) / 2, up: (box.minY + box.maxY) / 2 };
}

/**
 * Whether a size left off the middle, in each direction, all that began off it.
 * Twice the quantum the rule reads by, so that rounding never decides it.
 */
function nothingNewOnTheMiddle(before: Places, now: Places): boolean {
  const onIt = (mm: number) => Math.abs(mm) <= 2 * QUANTUM_MM;
  return DRAWN.every((id) => {
    const [was, is] = [before.get(id)!, now.get(id)!];
    return (onIt(was.across) || !onIt(is.across)) && (onIt(was.up) || !onIt(is.up));
  });
}

type Places = ReadonlyMap<FeatureId, ReturnType<typeof placeOf>>;

function placesOf(document: Document): Places {
  const paths = pathsOf(document);
  return new Map(DRAWN.map((id) => [id, placeOf(document, id, paths.get(id)!)]));
}

const size = fc.integer({ min: 400_000, max: 3_000_000 }).map((n) => quantise(n / 10_000));
const side = fc.constantFrom<Side>('width', 'height');
const turn = fc.oneof(
  fc.constantFrom(0, Math.PI / 2, Math.PI),
  fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
);

describe('a new width or height typed for a piece (9.31)', () => {
  it('keeps on the middle whatever was on it, on any piece however turned', () => {
    fc.assert(
      fc.property(size, size, side, size, turn, (width, height, which, mm, turned) => {
        const next = typed(panel(width, height, turned), which, mm);
        for (const id of ON_THE_MIDDLE)
          expect(Math.abs(placeOf(next, id).across), id).toBeLessThanOrEqual(QUANTUM_MM);
        expect(Math.abs(placeOf(next, 'fold-across').up)).toBeLessThanOrEqual(QUANTUM_MM);
      }),
    );
  });

  it('keeps a fold from edge to edge reaching both edges', () => {
    fc.assert(
      fc.property(size, size, side, size, turn, (width, height, which, mm, turned) => {
        const next = typed(panel(width, height, turned), which, mm);
        const outline = outlineOf(next);
        const down = placeOf(next, 'fold-down');
        const across = placeOf(next, 'fold-across');
        for (const [end, edge] of [
          [down.minY, -outline.height / 2],
          [down.maxY, outline.height / 2],
          [across.minX, -outline.width / 2],
          [across.maxX, outline.width / 2],
        ] as const)
          expect(Math.abs(end - edge)).toBeLessThanOrEqual(QUANTUM_MM);
      }),
    );
  });

  it('does not touch what was not centred, nor the other direction of what was', () => {
    fc.assert(
      fc.property(size, size, side, size, (width, height, which, mm) => {
        const before = panel(width, height);
        const next = typed(before, which, mm);
        // The same objects, so the same stored numbers.
        for (const id of ON_NEITHER) expect(featureOf(next, id), id).toBe(featureOf(before, id));
        for (const id of ['slot', 'screw'] as const) {
          const [was, is] = [pathOf(before, id), pathOf(next, id)].map((p) => PathOps.bbox(p)!);
          expect(is!.minY, id).toBe(was!.minY);
          if (which === 'height') expect(featureOf(next, id), id).toBe(featureOf(before, id));
        }
      }),
    );
  });

  it('keeps a slot and a screw their sizes', () => {
    fc.assert(
      fc.property(size, size, side, size, turn, (width, height, which, mm, turned) => {
        const before = panel(width, height, turned);
        const next = typed(before, which, mm);
        const slot = featureOf(next, 'slot').source;
        const screw = featureOf(next, 'screw').source;
        expect(slot).toMatchObject({ kind: 'shape', shape: { type: 'rect' } });
        if (slot.kind === 'shape' && slot.shape.type === 'rect') {
          expect(slot.shape.width).toBeCloseTo(6, 9);
          expect(slot.shape.height).toBeCloseTo(4, 9);
        }
        expect(screw).toMatchObject({ kind: 'shape', shape: { type: 'circle' } });
        if (screw.kind === 'shape' && screw.shape.type === 'circle')
          expect(screw.shape.radius).toBeCloseTo(2, 9);
      }),
    );
  });

  it('there and back, through sizes that put nothing new on the middle, gives the same drawing', () => {
    fc.assert(
      fc.property(
        size,
        size,
        fc.array(fc.tuple(side, size), { maxLength: 12 }),
        turn,
        (width, height, steps, turned) => {
          const before = panel(width, height, turned);
          const places = placesOf(before);
          let next = before;
          for (const [which, mm] of steps) {
            next = typed(next, which, mm);
            fc.pre(nothingNewOnTheMiddle(places, placesOf(next)));
          }
          next = typed(next, 'width', width);
          fc.pre(nothingNewOnTheMiddle(places, placesOf(next)));
          next = typed(next, 'height', height);
          const [drawn, redrawn] = [pathsOf(before), pathsOf(next)];
          for (const id of DRAWN) {
            const [was, is] = [PathOps.bbox(drawn.get(id)!)!, PathOps.bbox(redrawn.get(id)!)!];
            for (const key of ['minX', 'maxX', 'minY', 'maxY'] as const)
              expect(Math.abs(is[key] - was[key]), `${id} ${key}`).toBeLessThanOrEqual(QUANTUM_MM);
          }
        },
      ),
    );
  });

  // Nothing says why a line is on the middle, so one that a size puts there is
  // on it like any other. Undo is what goes back to where it was.
  it('keeps on the middle what a size on the way put there', () => {
    const before = panel(40, 40);
    expect(placeOf(before, 'hole-line').up).toBeCloseTo(10, 9);

    const onIt = typed(before, 'height', 60);
    expect(placeOf(onIt, 'hole-line').up).toBeCloseTo(0, 9);

    expect(placeOf(typed(onIt, 'height', 40), 'hole-line').up).toBeCloseTo(0, 9);
  });

  it('is one step of undo, which restores it exactly', () => {
    fc.assert(
      fc.property(size, size, side, size, (width, height, which, mm) => {
        const before = panel(width, height);
        const store = new DocumentStore(before);
        store.dispatch(setShape('outline', { ...outlineOf(before), [which]: mm }));
        store.undo();
        expect(store.getState().document.project).toEqual(before.project);
        expect(store.getState().canUndo).toBe(false);
      }),
    );
  });

  it('leaves everything alone when only a corner is typed', () => {
    const before = panel(100, 60);
    const outline = outlineOf(before);
    const next = setShape('outline', {
      ...outline,
      radii: { bottomLeft: 9, bottomRight: 9, topLeft: 9, topRight: 9 },
    }).apply(before);
    for (const id of [...ON_THE_MIDDLE, 'fold-across', ...ON_NEITHER] as const)
      expect(featureOf(next, id), id).toBe(featureOf(before, id));
  });

  it('refuses the size, as Scale does, when something that would move is locked', () => {
    const locked = setFeatureLocked(['fold-down'], true).apply(panel(100, 60));
    expect(typed(locked, 'width', 120).project).toBe(locked.project);
    // And says which it is, to the field that was typed in.
    expect(
      resizeRefusal(locked.project, 'outline', { ...outlineOf(locked), width: 120 }),
    ).toMatchObject({ code: 'FEATURE_LOCKED', facts: { featureId: 'fold-down' } });
  });

  it('takes the size when what is locked stays where it is', () => {
    const locked = setFeatureLocked(['screw-off', 'mark-off'], true).apply(panel(100, 60));
    const next = typed(locked, 'width', 120);
    expect(outlineOf(next).width).toBe(120);
    expect(
      resizeRefusal(locked.project, 'outline', { ...outlineOf(locked), width: 120 }),
    ).toBeNull();
    expect(featureOf(next, 'screw-off')).toBe(featureOf(locked, 'screw-off'));
  });

  it('centres a label by its words, still upright', () => {
    const document = addTextLabel('p', 'words', at(0, 0), 'Middle').apply(panel(100, 60));
    const box = placeOf(document, 'words');
    const { source } = featureOf(document, 'words');
    if (source.kind !== 'text') throw new Error('a label is made of words');
    const centred: Document = {
      project: {
        ...document.project,
        parts: document.project.parts.map((part) => ({
          ...part,
          features: part.features.map((each) =>
            each.id === 'words' && each.source.kind === 'text'
              ? ({ ...each, source: { ...source, at: at(-box.across, 25) } } as Feature)
              : each,
          ),
        })),
      },
    };
    expect(Math.abs(placeOf(centred, 'words').across)).toBeLessThanOrEqual(QUANTUM_MM);
    expect(Math.abs(placeOf(typed(centred, 'width', 140), 'words').across)).toBeLessThanOrEqual(
      QUANTUM_MM,
    );
  });

  it('leaves two holes evenly either side of the middle where they are: a limit', () => {
    const pair = [at(40, 30), at(80, 30)].map((centre, i) =>
      addHardwareHole('p', `pair-${String(i)}`, centre, 2),
    );
    const before = pair.reduce((document, command) => command.apply(document), panel(100, 60));
    const next = typed(before, 'width', 120);
    for (const id of ['pair-0', 'pair-1']) expect(featureOf(next, id)).toBe(featureOf(before, id));
  });
});
