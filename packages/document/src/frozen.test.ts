import { EPS_LENGTH, type Mm } from '@leathercad/core';
import {
  cornerDistances,
  evaluate,
  seamStructureProblems,
  type FeatureId,
  type MeasureRef,
  type Project,
  type ResolvedFeature,
  type Run,
} from '@leathercad/domain';
import {
  PathOps,
  uniformRadii,
  type CornerRadii,
  type Path,
  type Vec2,
} from '@leathercad/geometry';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  addAllowancePart,
  addFeature,
  addMeasurement,
  addPart,
  addSkiveBand,
  addStitchHoles,
  addStitchLine,
  deleteFeatures,
  emptyDocument,
  mirrorFeatures,
  planDelete,
  rectShape,
  rectanglePart,
  setDerivation,
  translateFeatures,
} from './commands.js';
import type { Command, Document } from './document.js';
import { copyFeatures, copyPieces, pastePieces } from './pieces.js';
import { addSeam } from './seams.js';
import { fromSide, middle, place, snapAt } from '../test/edges.js';
import { featureIn, run } from '../test/reading.js';

/**
 * What names a corner of an outline, when that outline is kept as it is drawn:
 * its original deleted, or not copied with it.
 *
 * A rectangle has four corners whatever its roundings, and so has a counterpart
 * of one, or an outline grown from one. The path it draws shows fewer, once a
 * rounding has used up a side. All of it is read off a document that shares no
 * object with the one before, as a file opened again shares none.
 */

const ORIGINALS = ['flap', 'outline'] as const;

/** A 100 × 60 flap, and its counterpart 20 mm below it in a piece of its own. */
const mirrored = (radii: Partial<CornerRadii>, ...more: Command[]): Document =>
  run(
    emptyDocument('doc'),
    addPart(rectanglePart(...ORIGINALS, 'Flap', shaped(100, 60, radii))),
    mirrorFeatures(['outline'], ['other'], { origin: { x: 0, y: -10 }, angleRad: 0 }, ['piece']),
    ...more,
  );

/** An outline grown 5 mm from stitching drawn as a rectangle. */
const grown = (radii: Partial<CornerRadii>, ...more: Command[]): Document =>
  run(
    emptyDocument('doc'),
    addAllowancePart(
      'piece',
      'outline',
      'other',
      { kind: 'shape', shape: shaped(100, 60, radii) },
      5,
    ),
    ...more,
  );

const shaped = (width: number, height: number, radii: Partial<CornerRadii>) => ({
  ...rectShape({ x: 0, y: 0 }, width, height),
  radii: { ...uniformRadii(0), ...radii },
});

const keep = deleteFeatures(['outline'], 'freeze-dependents');

/** The counterpart's piece pasted 100 mm lower, without the piece it mirrors. */
function pastedLower(document: Document): Document {
  const { pieces } = copyPieces(document.project, ['piece']);
  const named = pieces.parts.flatMap((part) => part.features.map((f) => `${f.id}-2`));
  const ids = { parts: ['piece-2'], features: named, seams: pieces.seams.map((s) => `${s.id}-2`) };
  return run(document, pastePieces(pieces, ids, null, { x: 0, y: -100 }));
}

/** Each feature as the project draws it once it is opened again. */
function reopened(project: Project): ReadonlyMap<FeatureId, ResolvedFeature> {
  return new Map(
    evaluate(structuredClone(project))
      .parts.flatMap((part) => part.features)
      .map((entry) => [entry.feature.id, entry]),
  );
}

function drawn(project: Project, id: FeatureId): Extract<ResolvedFeature, { ok: true }> {
  const entry = reopened(project).get(id);
  if (entry?.ok !== true) throw new Error(`${id} did not resolve: ${JSON.stringify(entry)}`);
  return entry;
}

const near = ({ x, y }: Vec2) => ({ x: expect.closeTo(x, 6), y: expect.closeTo(y, 6) });

function centreOf(project: Project, id: FeatureId): Vec2 {
  const [arc] = drawn(project, id).path.segments;
  if (arc?.kind !== 'arc') throw new Error(`${id} is not round`);
  return arc.centre;
}

describe('a hole placed from an edge of an outline that is kept as drawn', () => {
  it('stays where it was when a rounding has used up the side before its own', () => {
    const before = mirrored(
      { bottomRight: 60 },
      addFeature('piece', snapAt('snap', 'other', place(1, 12))),
    );
    expect(centreOf(before.project, 'snap')).toEqual(near({ x: 50, y: -68 }));

    const pasted = pastedLower(before).project;
    expect(centreOf(pasted, 'snap-2')).toEqual(near({ x: 50, y: -168 }));
    const kept = run(before, keep).project;
    expect(centreOf(kept, 'snap')).toEqual(near({ x: 50, y: -68 }));
  });

  it('is a free one there when the path shows no corner at an end of its edge', () => {
    const strap = run(
      emptyDocument('doc'),
      addPart(
        rectanglePart(...ORIGINALS, 'Strap', shaped(150, 30, { bottomRight: 15, topRight: 15 })),
      ),
      mirrorFeatures(['outline'], ['other'], { origin: { x: 0, y: -10 }, angleRad: 0 }, ['piece']),
      addFeature('piece', snapAt('end', 'other', place(2, 12))),
      addFeature('piece', snapAt('side', 'other', place(1, 12))),
    );
    const kept = run(strap, keep).project;
    for (const project of [strap.project, kept]) {
      expect(centreOf(project, 'end')).toEqual(near({ x: 12, y: -35 }));
      expect(centreOf(project, 'side')).toEqual(near({ x: 75, y: -38 }));
    }
    // Both ends of the square end are shown; one end of the long side is not.
    expect(featureIn(kept, 'end')?.source).toMatchObject({ sourceId: 'other', op: { edge: 0 } });
    expect(featureIn(kept, 'side')).toMatchObject({
      source: { kind: 'shape', shape: { type: 'circle', radius: 2 } },
      frozenFrom: 'Outline mirrored',
    });
  });

  it('is named among what a copy, or a delete, let go of', () => {
    const before = mirrored(
      { bottomRight: 60 },
      addFeature('piece', snapAt('snap', 'other', place(1, 12))),
    );
    const { frozen } = copyPieces(before.project, ['piece']);
    expect(frozen.map((loss) => loss.featureName)).toEqual(['Outline mirrored', 'Snap 4 mm']);
    expect(keep.labelFor?.(before)).toMatchObject({ dependents: 0, frozen: 2 });

    // Not when it is deleted itself.
    const both = deleteFeatures(['outline', 'snap'], 'freeze-dependents');
    expect(both.labelFor?.(before)).toMatchObject({ dependents: 0, frozen: 1 });
    expect(featureIn(run(before, both).project, 'snap')).toBeUndefined();
  });

  it('stays from its edge where the path shows it, and follows the outline', () => {
    const before = mirrored(
      { bottomRight: 60 },
      addFeature('piece', snapAt('snap', 'other', place(2, 12))),
    );
    const kept = run(before, keep, translateFeatures(['other'], { x: 7, y: 0 })).project;
    expect(featureIn(kept, 'snap')?.source).toMatchObject({ sourceId: 'other', op: { edge: 1 } });
    expect(centreOf(kept, 'snap')).toEqual(near({ x: 19, y: -50 }));
  });
});

describe('a seam on stitching that is kept as drawn', () => {
  it('is sewn from the ends of a partial run whose outline is deleted', () => {
    const whole = { kind: 'whole' } as const;
    const before = run(
      emptyDocument('doc'),
      addPart(rectanglePart(...ORIGINALS, 'Flap', shaped(100, 60, {}))),
      addStitchLine('flap', 'stitch', 'outline', 3),
      setDerivation('stitch', {
        type: 'offset',
        distanceMm: 3,
        side: 'inward',
        run: { kind: 'between', fromAnchor: 1, toAnchor: 3 },
      }),
      addStitchHoles('flap', 'holes', 'stitch'),
      addPart(rectanglePart('panel', 'panel-outline', 'Panel', shaped(80, 50, {}))),
      addStitchLine('panel', 'panel-stitch', 'panel-outline', 3),
      addStitchHoles('panel', 'panel-holes', 'panel-stitch'),
      addSeam({
        id: 'seam',
        a: { holeSetId: 'holes', stretch: { kind: 'between', fromAnchor: 1, toAnchor: 2 } },
        b: { holeSetId: 'panel-holes', stretch: whole },
      }),
    );
    const kept = run(before, keep).project;
    // The line is open: its corner 1 is where it starts, and 2 is the one it turns.
    expect(kept.seams?.[0]?.a.stretch).toEqual({
      kind: 'between',
      fromAnchor: 'start',
      toAnchor: 0,
    });
    expect(seamStructureProblems(structuredClone(kept))).toEqual([]);
  });

  it('is named when it needs a corner the copied stitching does not show', () => {
    const whole = { kind: 'whole' } as const;
    const line = (id: FeatureId, outline: FeatureId) => [
      addStitchLine('flap', id, outline, 3),
      addStitchHoles('flap', `${id}-holes`, id),
    ];
    const before = run(
      emptyDocument('doc'),
      addPart(
        rectanglePart(...ORIGINALS, 'Flap', shaped(100, 60, { topLeft: 30, bottomLeft: 30 })),
      ),
      ...line('stitch', 'outline'),
      ...line('second', 'outline'),
      addSeam({
        id: 'seam',
        a: { holeSetId: 'stitch-holes', stretch: { kind: 'between', fromAnchor: 0, toAnchor: 3 } },
        b: { holeSetId: 'second-holes', stretch: whole },
      }),
    );
    // Copied without the outline, the lines are drawn, and the left side has no corner left.
    const { copied, dropped, unsewn } = copyFeatures(before.project, [
      'stitch',
      'stitch-holes',
      'second',
      'second-holes',
    ]);
    expect(copied.features).toHaveLength(4);
    expect(copied.seams).toEqual([]);
    expect(dropped).toEqual([]);
    expect(unsewn).toEqual([{ aPartName: 'Flap', bPartName: 'Flap' }]);
    // With it, nothing is drawn that was not, and nothing is lost.
    expect(copyPieces(before.project, ['flap']).unsewn).toEqual([]);
  });
});

/** What a rounding can do to a side: nothing, some of it, or the whole of it. */
const radius = fc.oneof(
  fc.constantFrom(0, 30, 50, 60, 100),
  // A smaller one grown 5 mm grows its rounding error past `EPS_LENGTH`, and
  // what names it is then let go of where it is rather than kept.
  fc.double({ min: 0.01, max: 70, noNaN: true }),
);
const corner = fc.integer({ min: 0, max: 3 });
const between = fc
  .tuple(corner, fc.integer({ min: 1, max: 3 }))
  .map(([from, on]): Run => ({ kind: 'between', fromAnchor: from, toAnchor: (from + on) % 4 }));
const along = fc.oneof(
  fc.integer({ min: -9, max: 9 }).map((mm) => middle(mm)),
  fc.constantFrom(fromSide('before', 9), fromSide('after', 9)),
);

/** Everything that can name a corner of `other`, the outline of `piece`, by the corners it names. */
const naming = fc.record({
  along,
  edges: fc.shuffledSubarray([0, 1, 2, 3]),
  stitched: between,
  band: between,
  from: corner,
  to: corner,
});

function attached({ along: way, edges, stitched, band, from, to }: Naming): Command[] {
  const at = (featureId: FeatureId, anchor: number): MeasureRef => ({
    kind: 'anchor',
    featureId,
    anchor,
  });
  return [
    ...edges.map((edge) =>
      addFeature('piece', snapAt(`snap-${String(edge)}`, 'other', place(edge, 4, way))),
    ),
    addStitchLine('piece', 'stitch', 'other', 3),
    setDerivation('stitch', { type: 'offset', distanceMm: 3, side: 'inward', run: stitched }),
    addStitchHoles('piece', 'holes', 'stitch'),
    addSkiveBand('piece', 'band', 'other', band),
    // Not the 10 mm a new one is, which is what two 50 mm roundings leave of a
    // side: whether that draws is the last bit's to say, and a paste moves it.
    setDerivation('band', { type: 'skive-band', widthMm: 7, thicknessLeftMm: 0.6, run: band }),
    addMeasurement('size', 'aligned', at('other', from), at('other', to)),
    addMeasurement('seam-size', 'aligned', at('stitch', from), at('stitch', to)),
    addStitchLine('piece', 'round', 'other', 3),
    addStitchHoles('piece', 'round-holes', 'round'),
    addSeam({
      id: 'seam',
      a: {
        holeSetId: 'round-holes',
        stretch: { kind: 'between', fromAnchor: from, toAnchor: (from + 1) % 4 },
      },
      b: { holeSetId: 'holes', stretch: { kind: 'from', anchor: to, toward: 'next' } },
    }),
  ];
}
type Naming = typeof naming extends fc.Arbitrary<infer T> ? T : never;

/** A path's box and length, and its holes', moved up by `up`. */
function drawnAs(
  { path, holes }: { path: Path; holes?: { holes: readonly { point: { x: Mm; y: Mm } }[] } },
  up: Mm,
) {
  const box = PathOps.bbox(path)!;
  return [
    ...[box.minX, box.maxX, box.minY + up, box.maxY + up, PathOps.length(path)],
    ...(holes?.holes ?? []).flatMap(({ point }) => [point.x, point.y + up]),
  ];
}

/** How far along its holes' line each place a seam names is; null once there is no seam. */
function sewnFrom(project: Project, seamId: string): readonly (Mm | null)[] | null {
  const seam = project.seams?.find((each) => each.id === seamId);
  if (seam === undefined) return null;
  const entries = reopened(project);
  return [seam.a, seam.b].flatMap(({ holeSetId, stretch }) => {
    const entry = entries.get(holeSetId);
    if (entry?.ok !== true || stretch.kind === 'whole') return [null];
    const named =
      stretch.kind === 'between' ? [stretch.fromAnchor, stretch.toAnchor] : [stretch.anchor];
    return named.map((anchor) => {
      if (typeof anchor === 'number') return entry.anchors[anchor] ?? null;
      return anchor === 'start' ? 0 : PathOps.length(entry.path);
    });
  });
}

describe('everything that names a corner of an outline that is kept as drawn', () => {
  it('draws what it drew, or says its corner is missing, and never names another', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('mirrored' as const, 'grown' as const),
        fc.record({ bottomLeft: radius, bottomRight: radius, topLeft: radius, topRight: radius }),
        naming,
        fc.boolean(),
        (outlineOf, radii, more, isPasted) => {
          const before = (outlineOf === 'grown' ? grown : mirrored)(radii, ...attached(more));
          const after = isPasted ? pastedLower(before) : run(before, keep);
          const named = (id: string) => (isPasted ? `${id}-2` : id);
          const [was, is] = [reopened(before.project), reopened(after.project)];
          const up = isPasted ? 100 : 0;

          for (const [id, entry] of was) {
            if (id === 'outline') continue;
            const now = is.get(named(id));
            if (now?.ok === true && entry.ok) {
              const [a, b] = [drawnAs(entry, 0), drawnAs(now, up)];
              expect(b, id).toHaveLength(a.length);
              b.forEach((value, i) =>
                expect(Math.abs(value - a[i]!), id).toBeLessThan(EPS_LENGTH * 10),
              );
            } else if (entry.ok) {
              expect(now, id).toMatchObject({
                feature: { kind: 'measurement' },
                problem: { code: 'ANCHOR_MISSING' },
              });
            } else {
              expect(now?.ok ?? false, id).toBe(false);
            }
          }

          // A file is refused for a seam that names a corner its line has not got.
          expect(seamStructureProblems(structuredClone(after.project))).toEqual([]);
          const [sewn, stillSewn] = [
            sewnFrom(before.project, 'seam'),
            sewnFrom(after.project, named('seam')),
          ];
          stillSewn?.forEach((is, i) => {
            if (is !== null) expect(is).toBeCloseTo(sewn![i]!, 5);
          });
          if (isPasted) {
            const { unsewn } = copyPieces(before.project, ['piece']);
            expect(unsewn).toHaveLength(stillSewn === null ? 1 : 0);
          } else {
            const said = planDelete(before.project, ['outline']).seams;
            expect(said.map((seam) => seam.staysIfKept)).toEqual([stillSewn !== null]);
          }
          // Nothing is let go of that need not be: every corner is there to follow.
          if (cornerDistances(drawn(after.project, named('other')).path).length === 4) {
            for (const id of ['stitch', 'band', ...more.edges.map((k) => `snap-${String(k)}`)]) {
              expect(featureIn(after.project, named(id))?.source.kind, id).toBe('derived');
            }
            expect(stillSewn).not.toBeNull();
          }
        },
      ),
      { numRuns: 300 },
    );
  });
});
