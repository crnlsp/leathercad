import * as D from '@leathercad/document';
import {
  diagnose,
  evaluate,
  type FeatureId,
  type FromEdge,
  type HardwareHole,
  type PartId,
  type Project,
} from '@leathercad/domain';
import { buildExportScene, pageSetupFor, paginate } from '@leathercad/export';
import { MatOps, PathOps } from '@leathercad/geometry';
import { loadProject, saveProject } from '@leathercad/persist';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

/**
 * Every document the commands can make is one the app can open again.
 *
 * The promise behind Save: what the maker sees is what reopens. Two ordinary
 * gestures once broke it — mirroring an outline and mirroring a dimension (Q8,
 * Q9) — each saving a file the loader then refused, taking the crash-recovery
 * copy with it. Neither was a bug in the loader: the loader was right, and a
 * command had made a document the model does not allow. This walks random
 * sequences of the commands a maker can reach and holds every result to
 * three things: it saves, it reopens to the same file, and it paginates.
 *
 * Lives in the app because it is the one place that may import the document,
 * the file format and the export together.
 */

const SAVE = { applicationVersion: '0.0.0', now: () => new Date('2026-09-24T00:00:00.000Z') };

/** One step: which command, and small integers that pick its operands. */
interface Step {
  readonly kind: number;
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly x: number;
  readonly y: number;
}

const stepArb: fc.Arbitrary<Step> = fc.record({
  kind: fc.nat(),
  a: fc.nat(),
  b: fc.nat(),
  c: fc.nat(),
  x: fc.integer({ min: -200, max: 400 }),
  y: fc.integer({ min: -200, max: 300 }),
});

const at = (x: number, y: number) => ({ x, y });

/**
 * Turns a step into a command against the document as it now is.
 *
 * Operands are picked from what exists, so most steps mean something; ids for
 * new things are fresh, as the app's id factory makes them. A step that picks
 * nonsense is refused by its command, which is part of what is being tested.
 */
function commandFor(
  step: Step,
  project: Project,
  fresh: () => string,
): D.Command | null | undefined {
  const parts = project.parts;
  const features = parts.flatMap((part) => part.features);
  const part = parts.length === 0 ? undefined : parts[step.a % parts.length]!;
  const feature = features.length === 0 ? undefined : features[step.b % features.length]!;
  const other = features.length === 0 ? undefined : features[step.c % features.length]!;
  const size = 20 + (step.c % 120);

  switch (step.kind % 40) {
    case 0:
    case 1:
      return D.addPart(
        D.rectanglePart(fresh(), fresh(), 'Panel', D.rectShape(at(step.x, step.y), size, 60)),
      );
    case 2:
      return (
        part &&
        D.addCutOut(part.id, fresh(), {
          kind: 'shape',
          shape: D.rectShape(at(step.x / 4, step.y / 4), 10, 5),
        })
      );
    case 3:
      return part && feature && D.addStitchLine(part.id, fresh(), feature.id);
    case 4:
      return part && feature && D.addStitchHoles(part.id, fresh(), feature.id);
    case 5:
      return (
        part &&
        D.addFoldLine(part.id, fresh(), {
          kind: 'path',
          path: PathOps.polyline([at(step.x / 4, 0), at(step.x / 4, 60)], false),
        })
      );
    case 6:
      return (
        feature &&
        other &&
        D.addMeasurement(
          fresh(),
          'aligned',
          { kind: 'anchor', featureId: feature.id, anchor: step.a % 4 },
          { kind: 'anchor', featureId: other.id, anchor: step.c % 4 },
        )
      );
    case 7:
      return part && D.addTextLabel(part.id, fresh(), at(step.x / 4, step.y / 4), 'Keeper');
    case 8:
      return part && D.addHardwareHole(part.id, fresh(), at(step.x / 4, step.y / 4), 2);
    case 9:
      return D.addAllowancePart(fresh(), fresh(), fresh(), {
        kind: 'shape',
        shape: D.rectShape(at(step.x, step.y), size, 50),
      });
    case 10:
      return feature && D.deleteFeatures([feature.id], 'freeze-dependents');
    case 11:
      return feature && D.deleteFeatures([feature.id], 'delete-dependents');
    case 12:
      return (
        part && D.deletePart(part.id, step.c % 2 === 0 ? 'freeze-dependents' : 'delete-dependents')
      );
    case 13:
      return (
        part &&
        D.duplicatePart(
          part.id,
          fresh(),
          part.features.map(() => fresh()),
        )
      );
    case 14:
    case 15: {
      if (feature === undefined) return null;
      const axis = D.mirrorAxisFor(
        project,
        [feature.id],
        step.kind % 2 === 0 ? 'horizontal' : 'vertical',
      );
      return axis && D.mirrorFeatures([feature.id], [fresh()], axis, [fresh()]);
    }
    case 16:
      return feature && other && D.mirrorAcrossFold([feature.id], [fresh()], other.id);
    case 17:
      return feature && other && D.setSource(feature.id, other.id);
    case 18:
      return feature && D.translateFeatures([feature.id], at(step.x / 10, step.y / 10));
    case 19:
      return (
        feature &&
        D.transformFeatures([feature.id], MatOps.fromRotationAround(at(step.x, step.y), step.c / 7))
      );
    case 20:
      return feature && D.flipFeatures([feature.id], step.c % 2 === 0 ? 'horizontal' : 'vertical');
    case 21:
      return (
        feature && D.setShape(feature.id, D.rectShape(at(step.x, step.y), size, 40, step.c % 6))
      );
    case 22:
      return feature && D.setFeatureVisible([feature.id], step.c % 2 === 0);
    case 23:
      return part && D.setPartVisible(part.id, step.c % 2 === 0);
    case 24:
      return feature && D.setFeatureLocked([feature.id], step.c % 3 === 0);
    // A drawn outline, and the point edits that renumber its corners (3.9b):
    // every attachment has to come out of them still a file the loader takes.
    case 26:
      return D.addPart(
        D.pathPart(
          fresh(),
          fresh(),
          'Tab',
          PathOps.polyline(
            [
              at(step.x, step.y),
              at(step.x + size, step.y),
              at(step.x + size, step.y + 40),
              at(step.x + size / 2, step.y + 55),
              at(step.x, step.y + 40),
            ],
            true,
          ),
        ),
      );
    case 27:
      return (
        feature &&
        D.editPathPoint(
          step.c % 2 === 0
            ? { kind: 'move', featureId: feature.id, vertex: step.a % 6, to: at(step.x, step.y) }
            : { kind: 'insert', featureId: feature.id, segment: step.a % 6, t: 0.5 },
        )
      );
    case 28:
      return (
        feature && D.editPathPoint({ kind: 'remove', featureId: feature.id, vertex: step.a % 6 })
      );
    // What a hole is for (9.3a), said, changed and unsaid: wider than any hole
    // made here, since a narrower one is refused.
    case 29:
      return (
        feature &&
        D.setFastener(
          feature.id,
          step.c % 4 === 0 ? undefined : { name: 'Snap', widthMm: 500 + (step.c % 9) / 10 },
        )
      );
    case 30:
      return feature && D.setHardwareType(feature.id, step.c % 2 === 0 ? 'stud' : 'snap');
    case 31:
      return part && feature && D.addHoleRow(part.id, fresh(), feature.id);
    case 32:
      return feature && D.setCountedElsewhere(feature.id, step.c % 3 !== 0);
    // What a fold goes round (9.39), said, changed and unsaid.
    case 36:
      return (
        feature &&
        D.setFoldHardware(
          feature.id,
          step.c % 4 === 0
            ? undefined
            : { name: 'D-ring', insideMm: size / 3, thicknessMm: 3 + (step.c % 9) / 10 },
        )
      );
    // A hole placed from an edge (9.24a), as a file holds one.
    case 33:
      return (
        part &&
        feature &&
        D.addFeature(
          part.id,
          snapFrom(
            fresh(),
            feature.id,
            step.a % 5,
            step.x / 10,
            step.c % 2 === 0
              ? { from: 'middle', offsetMm: step.y / 10 }
              : {
                  from: 'side',
                  side: step.c % 4 === 1 ? 'before' : 'after',
                  insetMm: step.y / 10,
                },
          ),
        )
      );
    // An outline rounded right down one side, which shows fewer corners once it
    // is a drawn path than the four a rectangle has.
    case 34:
      return (
        feature &&
        D.setShape(feature.id, {
          ...D.rectShape(at(step.x, step.y), 40 + size, 40),
          radii: {
            bottomLeft: step.a % 4 === 0 ? 40 : 0,
            bottomRight: step.a % 4 === 1 ? 40 : 0,
            topLeft: 0,
            topRight: step.a % 2 === 0 ? 5 : 0,
          },
        })
      );
    // A piece copied without what it follows in another, and pasted.
    case 35: {
      if (part === undefined) return null;
      const { pieces } = D.copyPieces(project, [part.id]);
      const ids = {
        parts: [fresh()],
        features: part.features.map(() => fresh()),
        seams: pieces.seams.map(() => fresh()),
      };
      return D.pastePieces(pieces, ids, null, at(step.x, step.y));
    }
    // A hole kept from an edge, measured from another, and put by hand again (9.24b).
    case 37:
      return feature && D.placeHardwareFromEdge(feature.id);
    case 38: {
      if (feature === undefined || !D.isFromEdge(feature)) return null;
      const ways = (['middle', 'before', 'after'] as const).slice(step.c % 3);
      const op = D.distancesFrom(project, feature, step.a % 5, ways);
      return op && D.setDerivation(feature.id, op);
    }
    case 39:
      return feature && D.placeHardwareFreely(feature.id);
    default:
      return part && D.setPartQuantity(part.id, 1 + (step.c % 3));
  }
}

/** A snap placed from an edge of an outline (9.24a). */
const snapFrom = (
  id: FeatureId,
  sourceId: FeatureId,
  edge: number,
  insetMm: number,
  along: FromEdge['along'],
): HardwareHole => ({
  id,
  name: 'Snap 4 mm',
  visible: true,
  locked: false,
  kind: 'hardware-hole',
  hardwareType: 'snap',
  source: {
    kind: 'derived',
    sourceId,
    op: { type: 'from-edge', radiusMm: 2, edge, insetMm, along },
  },
});

/**
 * A flap rounded right down one side, and its counterpart in a piece of its own
 * with everything that names a corner: a snap, stitching along one edge and a
 * dimension. Drawing the counterpart leaves it showing fewer corners (9.24a),
 * which a handful of random steps from nothing hardly ever comes to.
 */
function counterpart(): D.Document {
  const shape = D.rectShape(at(0, 0), 100, 60);
  const axis = { kind: 'line' as const, origin: at(0, -10), angleRad: 0 };
  const [outline, other] = ['flap-outline', 'other-outline'];
  const corner = (anchor: number) => ({ kind: 'anchor' as const, featureId: other, anchor });
  return [
    D.addPart(
      D.rectanglePart('flap', outline, 'Flap', {
        ...shape,
        radii: { ...shape.radii, bottomRight: 60 },
      }),
    ),
    D.mirrorFeatures([outline], [other], axis, ['other']),
    D.addFeature('other', snapFrom('snap', other, 1, 12, { from: 'middle', offsetMm: 0 })),
    D.setFastener('snap', { name: 'Line 24 snap', widthMm: 14.3 }),
    D.addStitchLine('other', 'stitch', other, 3),
    D.setDerivation('stitch', {
      type: 'offset',
      distanceMm: 3,
      side: 'inward',
      run: { kind: 'between', fromAnchor: 2, toAnchor: 3 },
    }),
    D.addStitchHoles('other', 'holes', 'stitch'),
    D.addMeasurement('size', 'aligned', corner(1), corner(2)),
  ].reduce((document, command) => command.apply(document), D.emptyDocument('fuzz', 'Fuzz'));
}

/** Where a sequence starts: from nothing, or from the piece above. */
const startArb = fc.constantFrom(D.emptyDocument('fuzz', 'Fuzz'), counterpart());

/** Plays the steps, keeping every document along the way. */
function play(steps: readonly Step[], start: D.Document): Project[] {
  let n = 0;
  const fresh = () => `id-${String(n++).padStart(4, '0')}`;
  let document = start;
  const seen: Project[] = [];
  for (const step of steps) {
    const command = commandFor(step, document.project, fresh);
    if (command === null || command === undefined) continue;
    document = command.apply(document);
    seen.push(document.project);
  }
  return seen;
}

describe('every document the commands make', () => {
  it('saves, reopens to the same file, and paginates', () => {
    fc.assert(
      fc.property(fc.array(stepArb, { minLength: 1, maxLength: 14 }), startArb, (steps, start) => {
        for (const project of play(steps, start)) {
          const saved = saveProject(project, SAVE);
          const reopened = loadProject(saved).project;
          // Byte-equal after a second save: the file is a fixed point, which
          // is "reopens identically" without depending on in-memory rounding.
          expect(saveProject(reopened, SAVE)).toEqual(saved);
          expect(() =>
            paginate(
              buildExportScene(evaluate(reopened), reopened.name),
              pageSetupFor(reopened.settings),
            ),
          ).not.toThrow();
        }
      }),
      { numRuns: 300 },
    );
  });

  it('draws on the board, and lists in Problems, what it does once it is opened again', () => {
    fc.assert(
      fc.property(fc.array(stepArb, { minLength: 1, maxLength: 14 }), startArb, (steps, start) => {
        // Evaluation and Problems keep what they found from one document to the
        // next, by the object: a copy shares none, as a file opened again
        // shares none.
        for (const project of play(steps, start)) {
          const opened = structuredClone(project);
          expect(evaluate(project)).toEqual(evaluate(opened));
          expect(diagnose(project)).toEqual(diagnose(opened));
        }
      }),
      { numRuns: 300 },
    );
  });

  it('is the document it was, when a command changed nothing: Undo has a step for each edit', () => {
    fc.assert(
      fc.property(fc.array(stepArb, { minLength: 1, maxLength: 14 }), (steps) => {
        let n = 0;
        const fresh = () => `id-${String(n++).padStart(4, '0')}`;
        const store = new D.DocumentStore(D.emptyDocument('fuzz' as string, 'Fuzz'));
        // Each twice over: the second time, a setting is what it already is.
        for (const step of steps.flatMap((each) => [each, each])) {
          const before = store.getState().document;
          const command = commandFor(step, before.project, fresh);
          if (command === null || command === undefined) continue;
          store.dispatch(command);
          const after = store.getState().document;
          if (after !== before) expect(after.project).not.toEqual(before.project);
        }
      }),
      { numRuns: 300 },
    );
  });

  it('includes the two gestures that once did not (Q8, Q9)', () => {
    // Pinned as examples as well, so a change to the arbitrary above cannot
    // quietly stop reaching them.
    const outline = 'o' as FeatureId;
    let document = D.addPart(
      D.rectanglePart('p' as PartId, outline, 'Side', D.rectShape(at(0, 0), 80, 50)),
    ).apply(D.emptyDocument('qa'));
    document = D.addMeasurement(
      'm' as FeatureId,
      'aligned',
      { kind: 'anchor', featureId: outline, anchor: 3 },
      { kind: 'anchor', featureId: outline, anchor: 0 },
    ).apply(document);

    for (const ids of [[outline], ['m' as FeatureId]]) {
      const axis = D.mirrorAxisFor(document.project, ids, 'horizontal')!;
      const next = D.mirrorFeatures(ids, ['n' as FeatureId], axis, ['q' as PartId]).apply(document);
      expect(() => loadProject(saveProject(next.project, SAVE))).not.toThrow();
    }
  });
});
