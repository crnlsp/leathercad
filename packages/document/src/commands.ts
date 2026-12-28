import {
  COORDINATE_LIMIT_MM,
  approxEq,
  cleanName,
  quantise,
  type Mm,
  type Ulid,
} from '@leathercad/core';
import type {
  Derivation,
  EndOffsets,
  ExtentRef,
  Fastener,
  Feature,
  FeatureId,
  FeatureKind,
  FoldHardware,
  FoldLine,
  FoldNesting,
  HardwareHole,
  MarkingLine,
  PocketRequirement,
  ParametricShape,
  GeometrySource,
  Part,
  PartId,
  MeasureKind,
  MeasureRef,
  MirrorAxis,
  Orientation,
  PaperName,
  Problem,
  PunchedFeature,
  Project,
  ProjectSettings,
  ResolvedFeature,
  Run,
} from '@leathercad/domain';
import {
  DEFAULT_SETTINGS,
  additionRefusal,
  anchorsOf,
  asDrawn,
  cornersThroughEdit,
  dependentsOf,
  endOffsetsClearOfTheEdge,
  fastenerCovers,
  seamsDependingOn,
  derivationRefusal,
  evaluate,
  findFeature,
  followRefusal,
  isHolesAlongALine,
  fitsIn,
  isOpened,
  isHardwareName,
  isHardwareWidth,
  isPunched,
  keepsItsSize,
  lockRefusal,
  motionBetween,
  pathForShape,
  problem,
  punchRadius,
  referencesOf,
  transformShape,
  transformTextSource,
  withoutHardware,
} from '@leathercad/domain';
import {
  MatOps,
  PathOps,
  RectOps,
  Shapes,
  Vec2Ops,
  decomposeGlide,
  glideMatrix,
  transformKeepingRoundings,
  type Mat2x3,
  type Path,
  type Rect,
  type Vec2,
} from '@leathercad/geometry';

import { command, type Command, type Document, type HistoryLabel } from './document.js';
import { MIRRORED, ROW_NAME, holeName, withHardwareNames } from './hardwareNames.js';
import { withEdgesTurnedOver } from './edgesTurnedOver.js';
import { openedAtAny, withOpeningKept, withOpeningRemoved } from './foldAllowance.js';
import { fitsLosing, withFitKept, withFitsKept, withFitsTurnedOver } from './gussetFit.js';
import { followingAnother, holeLanded, isFromEdge, type HoleLanded } from './fromEdge.js';
import { frozenAs, isFreezable, withCornersShown } from './frozen.js';
import { keptCentred } from './keptCentred.js';
import { resolvedIn, withFeature } from './outlineKept.js';
import { cornersShown, renumberCorners } from './pathPoints.js';

export function emptyProject(id: Ulid, name = 'Untitled'): Project {
  return { id, name, settings: DEFAULT_SETTINGS, parts: [] };
}

/**
 * A new project's document. `paper` is what the maker starts projects on
 * (9.32), copied in: from then on it is the project's own.
 */
export function emptyDocument(
  id: Ulid,
  name?: string,
  paper?: Pick<ProjectSettings, 'paper' | 'orientation'>,
): Document {
  const project = emptyProject(id, name);
  if (paper === undefined) return { project };
  const { paper: size, orientation } = paper;
  return { project: { ...project, settings: { ...project.settings, paper: size, orientation } } };
}

/** Adds a part, optionally with its features already in place. */
export function addPart(part: Part): Command {
  return command({ action: 'add', name: part.name }, (document) => ({
    project: { ...document.project, parts: [...document.project.parts, part] },
  }));
}

/**
 * Adds a newly drawn piece under its default name, numbered at apply time
 * against the pieces the document has then (X35): "Panel", then "Panel 2".
 */
export function addNewPiece(part: Part): Command {
  return command({ action: 'add', name: part.name }, (document) =>
    addPart({ ...part, name: freshPieceName(document.project, part.name) }).apply(document),
  );
}

/**
 * Adds a feature to a part.
 *
 * A derived feature the reference graph would not allow — a missing source, a
 * loop, a pairing the compatibility table forbids — is refused and the document
 * left exactly as it was (S2–S4). The UI asks `derivationRefusal` for the reason.
 */
export function addFeature(partId: PartId, feature: Feature): Command {
  return command({ action: 'add', name: feature.name }, (document) => {
    if (derivationRefusal(document.project, feature) !== null) return document;
    // S5 and S6: one outline per part, and an outline that encloses something.
    // The UI asks `additionRefusal` for the reason.
    if (additionRefusal(document.project, partId, feature) !== null) return document;
    return {
      project: mapPart(document.project, partId, (part) => ({
        ...part,
        features: [...part.features, feature],
      })),
    };
  });
}

/**
 * Deletes features — never a feature the user did not name without being told
 * what to do with it (ADR 0009).
 *
 * With nothing depending on `ids`, it deletes. With dependents and no
 * `resolution`, it **refuses**, returning the document unchanged so the store
 * records nothing; the dialog reads `planDelete` and asks. `'delete-dependents'`
 * takes the whole chain; `'freeze-dependents'` keeps each direct dependent as
 * drawn geometry, deleting only what has no drawn form.
 *
 * Parts are never removed here, however empty they become: a part carries a
 * name and a quantity the user gave it, and goes only through `deletePart`.
 */
export function deleteFeatures(ids: Iterable<FeatureId>, resolution?: DeleteResolution): Command {
  const requested = [...new Set(ids)];

  return {
    label: { action: 'delete', count: requested.length },
    labelFor: (document) => deleteLabel(document.project, requested, resolution),
    apply: (document) => {
      if (requested.length === 0) return document;
      const outcome = resolveDelete(document.project, requested, resolution);
      if (outcome === null || outcome.gone.size === 0) return document;
      return { project: applyOutcome(outcome.project, outcome) };
    },
  };
}

/** Every name is cleaned as it is set (`cleanName`): a typed or pasted one is the trust boundary. */
export function renameFeature(id: FeatureId, typed: string): Command {
  const name = cleanName(typed);
  return command({ action: 'rename' }, (document) => ({
    project: mapFeature(document.project, id, (feature) => ({ ...feature, name })),
  }));
}

/**
 * Shows or hides features — one, or a whole selection as one step (8.8).
 *
 * Allowed on a locked feature on purpose: the lock protects the piece, not the
 * view. You pin the outline down so you cannot nudge it, and you still want to
 * hide it to see what is underneath. See `domain/lock.ts`.
 *
 * An array, not an `Iterable`: a `FeatureId` is a string, and a string is
 * iterable, so one id passed bare would be read as its characters.
 */
export function setFeatureVisible(ids: readonly FeatureId[], visible: boolean): Command {
  return command({ action: visible ? 'show' : 'hide', count: ids.length }, (document) =>
    withFlag(document, ids, 'visible', visible),
  );
}

/**
 * Pins features down, or lets them go (S7) — one, or a whole selection as one
 * step (8.8).
 *
 * One of the two commands that may change a locked feature, with hiding it, and
 * the only way back: `hitTest` and `snap` already skip a locked feature, so without this —
 * and without the parts panel it is reached from — locking an outline would
 * put it permanently out of reach (defect D8).
 */
export function setFeatureLocked(ids: readonly FeatureId[], locked: boolean): Command {
  return command({ action: locked ? 'lock' : 'unlock', count: ids.length }, (document) =>
    withFlag(document, ids, 'locked', locked),
  );
}

/**
 * Sets one of a feature's two view-and-pick flags on each of `ids`. Returns
 * the document itself when nothing changes: the store decides by identity, so
 * a no-op earns no undo entry.
 */
function withFlag(
  document: Document,
  ids: readonly FeatureId[],
  flag: 'visible' | 'locked',
  value: boolean,
): Document {
  const { project } = document;
  const wanted = new Set(ids);
  const changes = (feature: Feature): boolean => wanted.has(feature.id) && feature[flag] !== value;
  if (!project.parts.some((part) => part.features.some(changes))) return document;

  const parts = project.parts.map((part) =>
    part.features.some(changes)
      ? {
          ...part,
          features: part.features.map((feature) =>
            changes(feature) ? { ...feature, [flag]: value } : feature,
          ),
        }
      : part,
  );
  return { project: { ...project, parts } };
}

/** Replaces a parametric shape — the path is regenerated on evaluation. */
export function setShape(id: FeatureId, shape: ParametricShape): Command {
  const reshape = (project: Project): Project => {
    const reshaped = mapFeature(project, id, (feature) => {
      // A label is made of words; it has no shape to replace, and asking for
      // one is a no-op rather than a way to turn it into a rectangle.
      if (feature.kind === 'text-label') return feature;
      // Nor a dimension: it has no shape, it reads one.
      if (feature.kind === 'measurement') return feature;
      // Nor does a **derived** feature have a shape of its own. Replacing its
      // source here would silently detach it from what it follows — a stitch
      // line that stopped following its outline, a counterpart that stopped
      // mirroring — which is exactly what X3 forbids. The panel offers no
      // shape fields for one; this is the guarantee underneath that.
      if (feature.source.kind === 'derived') return feature;
      // A hole its hardware would fall through (9.3a); the field says so first.
      if (shape.type === 'circle' && outgrows(feature, shape.radius)) return feature;
      // Changed, not rebuilt: a shape source keeps whatever else it carries —
      // a newer build's unknown fields among them (file-format.md §4.3).
      return {
        ...feature,
        source:
          feature.source.kind === 'shape' ? { ...feature.source, shape } : { kind: 'shape', shape },
      };
    });
    return withHardwareNames(project, reshaped);
  };

  return command({ action: 'edit-shape' }, (document) => {
    // A piece's outline typed somewhere else, or turned, is the piece moved or
    // turned (Q30): the rule dragging and flipping follow. Everything in the
    // piece goes the way the outline did, refused whole if any of it cannot,
    // and the outline then takes exactly the numbers typed.
    const motion = outlineMotion(document.project, id, shape);
    if (motion === null) {
      // A new width or height keeps what was centred on the piece centred, and
      // a line from edge to edge reaching both (9.31), refused whole likewise.
      const moves = outlineResize(document.project, id, shape);
      if (movesRefusal(document.project, moves) !== null) return document;
      const project = reshape(transformEach(document, moves).project);
      return project === document.project ? document : { project };
    }

    const { features } = pieceScope(document.project, [id]);
    if (transformRefusal(document.project, features, motion) !== null) return document;
    return { project: reshape(transformFeatures(features, motion).apply(document).project) };
  });
}

/**
 * Why `id` cannot be converted to a drawn path, or `null` when it can (3.12).
 *
 * Asked by the panel before it offers the button, and by the command before
 * it acts, so the two cannot disagree (X1).
 */
export function convertToPathRefusal(project: Project, id: FeatureId): Problem | null {
  const planned = convertPlan(project, id);
  return 'problem' in planned ? planned.problem : null;
}

/**
 * Turns a shape into the drawn path it evaluates to (3.12): the explicit
 * escape hatch from X9, for a circle someone wants squashed or a rectangle
 * someone wants sheared.
 *
 * The path is `pathForShape`'s, so the feature draws exactly what it drew —
 * the same segments, the same corners and so the same anchors — and
 * everything that follows it resolves as it did. Only the record changes: the
 * shape's parameters are gone, and with them the radius, width or corners the
 * panel let the maker type. From then on it transforms as a drawn path does,
 * its arcs becoming cubics under an uneven scale (`geometry.md` §4.2 rule 2).
 *
 * The id, name, kind and role stay, so nothing following it is detached (X3).
 */
export function convertToPath(id: FeatureId): Command {
  return command({ action: 'convert-to-path' }, (document) => {
    const planned = convertPlan(document.project, id);
    return 'problem' in planned ? document : { project: planned.project };
  });
}

/**
 * The project with `id` converted, or why it cannot be.
 *
 * A rectangle has four corners from its parameters, whatever its radii (ADR
 * 0010, 2); a drawn path has the corners its path shows. They are the same
 * places, at the same distances along the same path, until a rounding uses up
 * a side: a rectangle rounded to a circle or a strap shows none, and one
 * rounded across a whole side hides the sharp corner after it. Each corner is
 * then followed to the drawn corner at its own distance — the same point of
 * the same path, not a search for a neighbour — and what is attached to one
 * the path does not show refuses the conversion (`CORNER_IN_USE`), as a point
 * edit that takes a corner away does.
 */
function convertPlan(
  project: Project,
  id: FeatureId,
): { readonly project: Project } | { readonly problem: Problem } {
  const found = findFeature(project, id);
  if (found === null) return { problem: problem('FEATURE_MISSING', { featureId: id }) };

  const locked = lockRefusal(project, [id]);
  if (locked !== null) return { problem: locked };

  const { feature } = found;
  const about = { featureId: feature.id, featureName: feature.name };
  if (feature.kind === 'text-label' || feature.source.kind !== 'shape') {
    return { problem: problem('NOT_A_SHAPE', about) };
  }
  // A punch is round, and the panel edits a hole by its diameter; an oval
  // opening is a cut-out, drawn as one.
  if (feature.kind === 'hardware-hole') return { problem: problem('HOLE_STAYS_ROUND', about) };

  const path = pathForShape(feature.source.shape);
  return renumberCorners(
    project,
    { ...feature, source: { kind: 'path', path } } as Feature,
    cornersShown(anchorsOf(feature.source, path), path),
  );
}

/** The move or turn a new shape for `id` would be, if `id` is a piece's outline. */
function outlineMotion(project: Project, id: FeatureId, shape: ParametricShape): Mat2x3 | null {
  const feature = project.parts.flatMap((part) => part.features).find((f) => f.id === id);
  if (feature === undefined || !isOutline(feature) || feature.source.kind !== 'shape') return null;
  const motion = motionBetween(feature.source.shape, shape);
  return motion === null || MatOps.isIdentity(motion) ? null : motion;
}

/**
 * Moves features by a millimetre delta.
 *
 * The translation case of `transformFeatures`, kept because moving is the
 * common thing and a matrix is a poor way to ask for it. The delta is
 * quantised (invariant 8): a drag's is the pointer's, and a smart guide's
 * *target − reference* (3.16) is then a whole number of quanta, so what was
 * on the storage grid stays on it and an edge lined up lands exactly.
 */
export function translateFeatures(ids: Iterable<FeatureId>, deltaMm: Vec2): Command {
  return transformFeatures(ids, MatOps.fromTranslation(Vec2Ops.quantiseVec(deltaMm)), {
    action: 'move',
  });
}

/**
 * Applies a transform to features.
 *
 * A parametric shape transforms **through its parameters** so it stays
 * parametric — a rectangle stays a rectangle you can retype the width of. A
 * drawn path has its points transformed, since it has no parameters to protect.
 *
 * A shape whose representation cannot survive the transform — a circle under a
 * non-uniform scale, which would become an ellipse — is **left exactly as it
 * was**, and the rest of the selection still moves. Nothing is silently demoted
 * to another representation; see `transformShape` for the rule. Ask
 * `refusedTransforms` first if you need to tell the user why.
 */
export function transformFeatures(
  ids: Iterable<FeatureId>,
  matrix: Mat2x3,
  label: HistoryLabel = { action: 'transform' },
): Command {
  const moves = alike(ids, matrix);
  return command(label, (document) => transformEach(document, moves));
}

/**
 * Why a new size typed for `id` is refused, or null: something centred on the
 * piece, or running from edge to edge, would have to move with it and is
 * locked (9.31), as Scale refuses a piece with a lock in it. What is locked and
 * would stay where it is refuses nothing. The fields ask before `setShape` acts,
 * so the two cannot disagree (X1).
 */
export function resizeRefusal(
  project: Project,
  id: FeatureId,
  shape: ParametricShape,
): Problem | null {
  return movesRefusal(project, outlineResize(project, id, shape));
}

/** What a piece's outline typed to another size takes with it: see `keptCentred`. */
function outlineResize(project: Project, id: FeatureId, shape: ParametricShape): Moves {
  const outline = findFeature(project, id)?.feature;
  return outline !== undefined &&
    isOutline(outline) &&
    outline.source.kind === 'shape' &&
    outline.source.shape.type === 'rect' &&
    shape.type === 'rect'
    ? keptCentred(project, id, outline.source.shape, shape)
    : new Map();
}

/**
 * The transform each feature a gesture takes is given. Every gesture gives
 * all of them one matrix but a piece's scale, which keeps what is made to a
 * size its size (Q31).
 */
export type Moves = ReadonlyMap<FeatureId, Mat2x3>;

/** One matrix for every feature named. */
function alike(ids: Iterable<FeatureId>, matrix: Mat2x3): Moves {
  return new Map([...ids].map((id) => [id, matrix] as const));
}

/** `transformFeatures`, with a matrix of its own for each feature. */
export function transformEach(document: Document, moves: Moves): Document {
  if (moves.size === 0) return document;
  // A mixed selection is refused whole (S7). Moving the free half would
  // leave the drawing somewhere the user did not ask for and cannot see at
  // a glance — worse than not moving at all. The same for anything that
  // cannot take the transform (Q30): a stretched piece once left its rivet
  // and its labels where they were, and said so only while the mouse was
  // down.
  if (lockRefusal(document.project, [...moves.keys()]) !== null) return document;
  let carried: Project | null = null;
  const carriedOnce = () => (carried ??= carriedOut(document.project, moves));
  const holes = holesLanded(document.project, moves, carriedOnce);
  if (refusedEach(document.project, moves, holes).length > 0) return document;

  // Everything refused is everything unchanged, and a no-op earns no
  // history: "Undo Move" with nothing behind it is worse than no entry.
  let project = carriedOnce();
  for (const landed of holes.values()) {
    if ('hole' in landed) project = withFeature(project, landed.hole);
  }
  return movedAnything(document.project, project) ? { project } : document;
}

/** The project once a gesture has moved everything with a place of its own, and what follows has followed. */
function carriedOut(project: Project, moves: Moves): Project {
  const next: Project = {
    ...project,
    parts: project.parts.map((part) => ({
      ...part,
      ...grainMovedWith(part, moves),
      features: part.features.map((feature) => {
        const matrix = moves.get(feature.id);
        return matrix === undefined
          ? feature
          : transformFeature(
              feature,
              matrix,
              feature.kind !== 'text-label' &&
                feature.source.kind === 'derived' &&
                moves.has(feature.source.sourceId),
            );
      }),
    })),
  };
  const kept = cornersKept(project, next, moves);
  return withFitsTurnedOver(project, withEdgesTurnedOver(project, kept, moves), moves);
}

/**
 * Each hole kept from an edge that a gesture gives other distances, as it then
 * is, or why it cannot be had there (9.24b).
 *
 * One rule, whatever carries its outline — a piece, a fold it is mirrored
 * across, the stitching it grows from, any chain of them: **it lands where a
 * free hole there would**, measured on its outline as the gesture leaves it. So
 * it is never carried and moved as well, and one that goes with its outline has
 * the distances it had. The exception is a gesture that resizes what its outline
 * is drawn from: a distance is kept through a size (D10), and the hole follows.
 */
function holesLanded(
  project: Project,
  moves: Moves,
  carried: () => Project,
): ReadonlyMap<FeatureId, HoleLanded> {
  const features = project.parts.flatMap((part) => part.features);
  const holes = features.filter(isFromEdge).filter(({ id }) => moves.has(id));
  if (holes.length === 0) return new Map();

  const byId = new Map(features.map((feature) => [feature.id, feature] as const));
  const was = resolvedIn(project);
  const isRigid = [...moves.values()].every((matrix) => MatOps.isIsometry(matrix));
  let is: ReturnType<typeof resolvedIn> | null = null;

  const landed = new Map<FeatureId, HoleLanded>();
  for (const hole of holes) {
    const matrix = moves.get(hole.id)!;
    const carriers = [...upstreamOf(byId, hole)];
    const isCarried = carriers.some((id) => moves.has(id));
    if (!isRigid && moves.has(rootOf(byId, hole).id)) continue;
    // Where all its outline is made of goes one way with it, as in a piece dragged
    // whole, so does its outline: it is not evaluated only to find that out.
    if (isCarried && isRigid && carriers.every((id) => moves.get(id) === matrix)) continue;
    // One that is nowhere has nowhere to land, and does not hold up what it follows.
    if (isCarried && was.get(hole.id)?.ok !== true) continue;
    const after = () => (isRigid && !isCarried ? was : (is ??= resolvedIn(carried())));
    landed.set(hole.id, holeLanded(was, hole, matrix, after));
  }
  return landed;
}

/** Everything a feature is made of, however far up: what it follows, and what places that. */
export function upstreamOf(
  byId: ReadonlyMap<FeatureId, Feature>,
  feature: Feature,
): ReadonlySet<FeatureId> {
  const found = new Set<FeatureId>();
  const wanted = [...referencesOf(feature)];
  for (let id = wanted.pop(); id !== undefined; id = wanted.pop()) {
    const above = byId.get(id);
    if (above === undefined || found.has(id)) continue;
    found.add(id);
    wanted.push(...referencesOf(above));
  }
  return found;
}

/**
 * Where each corner of a drawn path went under `matrix`, or null when all are
 * where they were. An uneven scale keeps a rounding round
 * (`transformKeepingRoundings`); one it cannot keep is a corner no longer, and
 * the corners after it are numbered anew.
 */
function cornersUnder(feature: Feature, matrix: Mat2x3): readonly (number | null)[] | null {
  if (feature.kind === 'text-label' || feature.source.kind !== 'path') return null;
  if (MatOps.isSimilarity(matrix)) return null;
  const before = feature.source.path;
  const corners = cornersThroughEdit(before, transformKeepingRoundings(before, matrix));
  return corners.every((corner, i) => corner === i) ? null : corners;
}

/** What is attached to a stretched path's corners, still attached to the same ones (ADR 0010). */
function cornersKept(before: Project, after: Project, moves: Moves): Project {
  let project = after;
  for (const feature of before.parts.flatMap((part) => part.features)) {
    const matrix = moves.get(feature.id);
    const corners = matrix === undefined ? null : cornersUnder(feature, matrix);
    if (corners === null) continue;
    // Refused before it came here if a corner in use were lost: `refusedEach`.
    const kept = renumberCorners(project, findFeature(project, feature.id)!.feature, corners);
    if ('project' in kept) project = kept.project;
  }
  return project;
}

/**
 * A piece's grain, turned or mirrored the way its outline is (9.22): the grain
 * is in the piece's own frame, and whatever turns the piece on the board turns
 * the leather it is cut from with it. Nothing when the grain is not said or
 * the outline stays where it is.
 */
function grainMovedWith(part: Part, moves: Moves): Pick<Part, 'grainDeg'> {
  const outline = part.features.find(isOutline);
  const matrix = outline === undefined ? undefined : moves.get(outline.id);
  if (part.grainDeg === undefined || matrix === undefined) return {};
  const radians = (part.grainDeg * Math.PI) / 180;
  const turned = MatOps.applyDirection(matrix, { x: Math.cos(radians), y: Math.sin(radians) });
  return { grainDeg: grainDegrees((Vec2Ops.angleOf(turned) * 180) / Math.PI) };
}

/** Degrees folded onto `[0, 180)` and quantised (invariant 8): a grain has no head. */
function grainDegrees(degrees: number): number {
  const folded = quantise(((degrees % 180) + 180) % 180);
  return folded >= 180 ? 0 : folded;
}

/** A scale about a fixed point, by a factor along each axis: what Scale asks for. */
interface Scaling {
  readonly pivot: Vec2;
  readonly factors: Vec2;
}

/**
 * Resizes the selection (Q31).
 *
 * A piece's outline, or a part picked by its heading, stands for the whole
 * piece, as it does for every other gesture (`pieceScope`): hidden features
 * included, and refused whole if any of it cannot take the scale. Within the
 * piece, what is made to a size keeps it (`keepsItsSize`) and only where it
 * sits is scaled — a 4 mm rivet hole in a piece grown half again is still
 * 4 mm, not 6. Anything else selected scales alone, as it always has.
 */
export function scaleFeatures(ids: readonly FeatureId[], scaling: Scaling): Command {
  return command({ action: 'scale' }, (document) => {
    const scaled = transformEach(document, scaleMoves(document.project, ids, scaling));
    // A hole scaled by itself is another size of hole, and is named so (H9).
    return scaled === document
      ? document
      : { project: withHardwareNames(document.project, scaled.project) };
  });
}

/** Why scaling `ids` would refuse, or `null`: the question Scale asks as it goes (X1). */
export function scaleRefusal(
  project: Project,
  ids: readonly FeatureId[],
  scaling: Scaling,
): Problem | null {
  return movesRefusal(project, scaleMoves(project, ids, scaling));
}

function scaleMoves(project: Project, ids: readonly FeatureId[], scaling: Scaling): Moves {
  const { pivot, factors } = scaling;
  Vec2Ops.assertFiniteVec(pivot, 'scale pivot');
  Vec2Ops.assertFiniteVec(factors, 'scale factors');
  const matrix = MatOps.composeAll(
    MatOps.fromTranslation({ x: -pivot.x, y: -pivot.y }),
    MatOps.fromScale(factors.x, factors.y),
    MatOps.fromTranslation(pivot),
  );
  const scoped = new Set(pieceScope(project, ids).features);

  const moves = new Map<FeatureId, Mat2x3>();
  for (const part of project.parts) {
    const whole = part.features.some((feature) => isOutline(feature) && scoped.has(feature.id));
    for (const feature of part.features) {
      if (!scoped.has(feature.id)) continue;
      const at = whole && keepsItsSize(feature) ? placementOf(project, feature) : null;
      moves.set(feature.id, at === null ? matrix : keepingSize(matrix, factors, at));
    }
  }
  return moves;
}

/**
 * Where a feature made to a size sits: a shape's own centre, or the middle of
 * what anything else draws — a label's box, a hole frozen into a path. Null
 * when it draws nothing, and then it simply scales: there is nothing to see.
 */
function placementOf(project: Project, feature: Feature): Vec2 | null {
  if (feature.source.kind !== 'shape') return centreOf(project, [feature.id]);
  const { shape } = feature.source;
  return shape.type === 'rect'
    ? { x: shape.origin.x + shape.width / 2, y: shape.origin.y + shape.height / 2 }
    : shape.centre;
}

/**
 * Taken to where `matrix` sends `at`, the right size: turned over about `at`
 * if the scale turns the piece over, and never resized. So a round hole stays
 * round under a stretch, and a label stays a label (Q31).
 */
function keepingSize(matrix: Mat2x3, factors: Vec2, at: Vec2): Mat2x3 {
  return MatOps.composeAll(
    MatOps.fromTranslation({ x: -at.x, y: -at.y }),
    MatOps.fromScale(Math.sign(factors.x), Math.sign(factors.y)),
    MatOps.fromTranslation(MatOps.apply(matrix, at)),
  );
}

/**
 * Which way a flip mirrors.
 *
 * Named for what the user sees happen, as every drawing tool names it:
 * `horizontal` swaps left and right, across a vertical axis.
 */
export type FlipAxis = 'horizontal' | 'vertical';

/**
 * Mirrors the selection about its own centre.
 *
 * About the centre rather than a chosen axis, because that is the flip a
 * person means when they flip one piece: it stays where it is and faces the
 * other way. Mirroring a feature *to* somewhere — a linked counterpart across
 * a fold — is a derivation, and that is slice 4.8 (ADR 0012), not this.
 *
 * A piece's outline stands for the whole piece (Q28): see `flipScope`.
 *
 * Nothing moves if the selection has no geometry to measure, and whatever
 * cannot survive a mirror refuses through the usual path: a derived feature
 * follows its source, and a label would read backwards.
 */
export function flipFeatures(ids: Iterable<FeatureId>, axis: FlipAxis): Command {
  const requested = [...new Set(ids)];

  return {
    label: { action: axis === 'horizontal' ? 'flip-horizontal' : 'flip-vertical' },
    apply: (document) => {
      const { targets, labels, about } = flipScope(document.project, requested);
      const centre = centreOf(document.project, about);
      if (centre === null) return document;
      // Refused whole, labels included: they move with the piece now.
      if (lockRefusal(document.project, [...targets, ...labels]) !== null) return document;

      const mirror = mirrorAbout(centre, axis);
      let next = transformFeatures(targets, mirror).apply(document);
      for (const [id, place] of readablePlaces(document.project, labels, mirror)) {
        next = {
          project: mapFeature(next.project, id, (feature) =>
            feature.source.kind === 'text'
              ? ({ ...feature, source: { ...feature.source, ...place } } as Feature)
              : feature,
          ),
        };
      }

      // A flip everything refused is a no-op, and a no-op earns no history:
      // "Flip horizontal" in the undo menu with nothing behind it is worse
      // than no entry at all.
      return movedAnything(document.project, next.project) ? next : document;
    },
  };
}

/**
 * Why flipping this selection would refuse, or `null`.
 *
 * The same check the command makes, asked first — the pattern every refusal
 * here follows (X1). The panel disables its Flip buttons with this and shows
 * the reason, rather than offering a gesture that quietly does nothing.
 */
export function flipRefusal(
  project: Project,
  ids: Iterable<FeatureId>,
  axis: FlipAxis,
): Problem | null {
  const { targets, labels, about } = flipScope(project, [...new Set(ids)]);

  // The lock first: it refuses the whole selection, so it is the reason, not
  // one of several. Without it the button stays enabled on a locked piece and
  // pressing it does nothing (S7, X1).
  const locked = lockRefusal(project, [...targets, ...labels]);
  if (locked !== null) return locked;

  // What cannot be drawn has no middle, and is refused for what it is all the
  // same: a line that follows another is not flipped by itself wherever it is.
  const centre = centreOf(project, about) ?? { x: 0, y: 0 };
  return refusedTransforms(project, targets, mirrorAbout(centre, axis))[0]?.problem ?? null;
}

/** What a gesture on a selection moves (Q28, Q30): see `pieceScope`. */
export interface PieceScope {
  /** Everything the gesture moves: the selection, each piece in it made whole. */
  readonly features: readonly FeatureId[];
  /** The labels of those whole pieces, which a mirror moves readably instead. */
  readonly labels: readonly FeatureId[];
  /** What the gesture is centred on: a piece by its outline, anything else by itself. */
  readonly about: readonly FeatureId[];
}

/**
 * What a gesture on `ids` moves — a flip (Q28), a move or a turn (Q30) — and
 * what it is centred on.
 *
 * A piece's outline stands for the piece. A gesture on it takes everything in
 * its part — cut-outs, holes, folds, markings, counterparts, labels, hidden
 * features too — so an asymmetric piece keeps its slots where they belong
 * rather than leaving them where the outline was: the pattern a maker would
 * cut the wrong leather to. A part picked by its heading is its features, so
 * it comes out the same. Anything else moves on its own, as it always has.
 */
export function pieceScope(project: Project, ids: readonly FeatureId[]): PieceScope {
  const wanted = new Set(ids);
  const pieces = project.parts.filter((part) =>
    part.features.some((feature) => wanted.has(feature.id) && isOutline(feature)),
  );
  if (pieces.length === 0) return { features: [...ids], labels: [], about: [...ids] };

  const inPieces = new Set(pieces.flatMap((part) => part.features.map((feature) => feature.id)));
  const loose = ids.filter((id) => !inPieces.has(id));
  const features = pieces.flatMap((part) => part.features);
  return {
    features: [...loose, ...features.map((feature) => feature.id)],
    labels: features.filter((feature) => feature.kind === 'text-label').map((f) => f.id),
    about: [...loose, ...features.filter(isOutline).map((feature) => feature.id)],
  };
}

function isOutline(feature: Feature): boolean {
  return feature.kind === 'cut-contour' && feature.role === 'outer';
}

/**
 * What a flip mirrors, and the labels it moves readably instead (Q28):
 * mirrored text reads backwards.
 */
function flipScope(
  project: Project,
  ids: readonly FeatureId[],
): { targets: FeatureId[]; labels: readonly FeatureId[]; about: readonly FeatureId[] } {
  const { features, labels, about } = pieceScope(project, ids);
  const readable = new Set(labels);
  return { targets: features.filter((id) => !readable.has(id)), labels, about };
}

/**
 * Where each label in a flipped piece goes (Q28): its box onto the mirror of
 * its box, still reading forwards. A label's path is its text box, so the
 * box's centre is exact. Turned by −2θ about that centre, then slid to the
 * centre's mirror — a turn and a slide, never a mirror, so the words keep
 * reading; and its tops face the way the mirror sends them, so a label run
 * along an edge still faces out. Written as a place and a turn rather than
 * put through a matrix, which would rescale the size by a rounding error.
 */
function readablePlaces(
  project: Project,
  labels: readonly FeatureId[],
  mirror: Mat2x3,
): [FeatureId, { at: Vec2; rotationRad: number }][] {
  const wanted = new Set(labels);
  const places: [FeatureId, { at: Vec2; rotationRad: number }][] = [];
  for (const entry of evaluate(project).parts.flatMap((part) => part.features)) {
    const { feature } = entry;
    if (!entry.ok || !wanted.has(feature.id) || feature.source.kind !== 'text') continue;
    const box = PathOps.bbox(entry.path);
    if (box === null) continue;
    const centre = RectOps.centre(box);
    const to = MatOps.apply(mirror, centre);
    const turned = MatOps.apply(
      MatOps.fromRotationAround(centre, -2 * feature.source.rotationRad),
      feature.source.at,
    );
    places.push([
      feature.id,
      {
        at: { x: turned.x + to.x - centre.x, y: turned.y + to.y - centre.y },
        rotationRad: -feature.source.rotationRad,
      },
    ]);
  }
  return places;
}

/**
 * Whether a move changed anything a piece is, its grain and its seams included:
 * a rectangle flipped about its own middle lands on itself, and is no edit.
 */
function movedAnything(before: Project, after: Project): boolean {
  if (before.seams !== after.seams) return true;
  const was = new Map<FeatureId, Feature>();
  for (const part of before.parts) {
    for (const feature of part.features) was.set(feature.id, feature);
  }

  return after.parts.some(
    (part, i) =>
      !sameValue(before.parts[i]?.grainDeg, part.grainDeg) ||
      part.features.some((feature) => !sameValue(was.get(feature.id), feature)),
  );
}

/** A reflection about a line through `centre`, along one of the axes. */
function mirrorAbout(centre: Vec2, axis: FlipAxis): Mat2x3 {
  return MatOps.composeAll(
    MatOps.fromTranslation({ x: -centre.x, y: -centre.y }),
    axis === 'horizontal' ? MatOps.fromScale(-1, 1) : MatOps.fromScale(1, -1),
    MatOps.fromTranslation(centre),
  );
}

/** The centre of everything named that actually resolved to geometry. */
function centreOf(project: Project, ids: readonly FeatureId[]): Vec2 | null {
  const wanted = new Set(ids);
  const boxes = [];

  for (const part of evaluate(project).parts) {
    for (const entry of part.features) {
      if (!entry.ok || !wanted.has(entry.feature.id)) continue;
      const box = PathOps.bbox(entry.path);
      if (box !== null) boxes.push(box);
    }
  }

  const bounds = RectOps.unionAll(boxes);
  return bounds === null ? null : RectOps.centre(bounds);
}

/** A feature that would refuse the transform, and the problem that refuses it. */
export interface RefusedTransform {
  readonly featureId: FeatureId;
  readonly problem: Problem;
}

/**
 * Which features would refuse `matrix`, and why — without applying anything.
 *
 * The tool asks this to decide whether to explain itself; the command uses the
 * same `transformShape` underneath, so the answer cannot disagree with what
 * actually happens.
 */
/**
 * Why transforming `ids` by `matrix` would refuse, or `null` — the question
 * Move, Rotate and Scale ask as they go, so a gesture that does nothing says
 * why (X1, X3). The lock first: it refuses the whole gesture, so it is the
 * reason, not one of several.
 */
export function transformRefusal(
  project: Project,
  ids: Iterable<FeatureId>,
  matrix: Mat2x3,
): Problem | null {
  return movesRefusal(project, alike(ids, matrix));
}

/** `transformRefusal`, with a matrix of its own for each feature. */
export function movesRefusal(project: Project, moves: Moves): Problem | null {
  return lockRefusal(project, [...moves.keys()]) ?? refusedEach(project, moves)[0]?.problem ?? null;
}

export function refusedTransforms(
  project: Project,
  ids: Iterable<FeatureId>,
  matrix: Mat2x3,
): RefusedTransform[] {
  return refusedEach(project, alike(ids, matrix));
}

/** `refusedTransforms`, with a matrix of its own for each feature. */
function refusedEach(
  project: Project,
  moves: Moves,
  holes = holesLanded(project, moves, () => carriedOut(project, moves)),
): RefusedTransform[] {
  const targets: ReadonlySet<FeatureId> = new Set(moves.keys());
  const refused: RefusedTransform[] = [];

  const byId = new Map(
    project.parts.flatMap((part) => part.features).map((f) => [f.id, f] as const),
  );
  const fits = fitsIn(project);

  for (const part of project.parts) {
    for (const feature of part.features) {
      const matrix = moves.get(feature.id);
      if (matrix === undefined) continue;

      // A hole kept from an edge has distances for a gesture to land in.
      if (isFromEdge(feature)) {
        const landed = holes.get(feature.id);
        if (landed !== undefined && 'problem' in landed) {
          refused.push({ featureId: feature.id, problem: landed.problem });
        }
        continue;
      }

      if (feature.kind !== 'text-label' && feature.source.kind === 'derived') {
        // A mirror has a placement of its own, so it moves, turns and flips.
        // The one thing it cannot do is change size: a counterpart is the size
        // of its original, and a reflection-and-slide has nowhere to put a
        // scale. One question answers it — is this a distance-preserving
        // transform — which covers shears as well, for the same reason.
        if (feature.source.op.type === 'mirror') {
          // A **fold-tracked** counterpart is placed by its fold, so no
          // gesture on it is absorbed. The general rule this is the first
          // instance of: dragging a derived, linked result must not silently
          // break or half-alter the relationship. Absorbing it would slide one
          // half of a folded piece along the spine; detaching from the fold
          // would break the link the maker asked for (X3). So it is refused,
          // and the message names the two things that do move it.
          if (feature.source.op.axis.kind === 'fold') {
            const foldId = feature.source.op.axis.foldId;
            // Dragged *with* its source or its fold, it is not being asked to
            // go anywhere of its own: the source moves and it re-mirrors, or
            // the fold moves and it follows. Only a counterpart dragged on its
            // own has been asked for something the fold decides.
            if (targets.has(feature.source.sourceId) || targets.has(foldId)) {
              const line =
                targets.has(feature.source.sourceId) && targets.has(foldId)
                  ? capturedLineOf(project, foldId)
                  : null;
              if (line?.kind === 'line' && carriedMirror(line, 0, matrix) === null) {
                refused.push({
                  featureId: feature.id,
                  problem: problem('MIRROR_WOULD_SCALE', {
                    featureId: feature.id,
                    featureName: feature.name,
                    sourceName: byId.get(feature.source.sourceId)?.name ?? 'its original',
                  }),
                });
              }
              continue;
            }

            const fold = byId.get(foldId);
            refused.push({
              featureId: feature.id,
              problem: problem('MIRROR_PLACED_BY_FOLD', {
                featureId: feature.id,
                featureName: feature.name,
                foldName: fold?.name ?? 'its fold',
                sourceName: byId.get(feature.source.sourceId)?.name ?? 'its original',
              }),
            });
            continue;
          }

          // With its original, a counterpart can follow a scale only when
          // its carried axis is still a reflection-and-slide. An uneven scale
          // across a diagonal would need a shear; refusing it prevents the
          // source moving while the axis silently stays behind.
          const follows = movesWithItsSource(byId, feature, targets);
          if (
            follows
              ? carriedMirror(feature.source.op.axis, feature.source.op.glideMm, matrix) === null
              : !MatOps.isIsometry(matrix)
          ) {
            refused.push({
              featureId: feature.id,
              problem: problem('MIRROR_WOULD_SCALE', {
                featureId: feature.id,
                featureName: feature.name,
                sourceName: byId.get(feature.source.sourceId)?.name ?? 'its original',
              }),
            });
          }
          continue;
        }

        // Any other derived feature has no geometry of its own to move. Moved
        // with what it follows, it follows; moved alone, nothing happens — and
        // the user is told why rather than left watching it not move (X3).
        if (!movesWithItsSource(byId, feature, targets)) {
          const root = rootOf(byId, feature);
          refused.push({
            featureId: feature.id,
            problem: problem('DERIVED_MOVED_ALONE', {
              featureId: feature.id,
              featureName: feature.name,
              rootId: root.id,
              rootName: root.name,
            }),
          });
        }
        continue;
      }

      if (feature.kind === 'text-label') {
        const turned = transformTextSource(feature.source, matrix);
        if (!turned.ok) refused.push({ featureId: feature.id, problem: turned.error });
        continue;
      }

      // Scale reads its sizes off the board, where the outline is longer than
      // it was drawn, and scales the drawing: it would land on neither (9.1b).
      if (isOpened(feature) && !MatOps.isIsometry(matrix)) {
        refused.push({ featureId: feature.id, problem: allowanceApplied(feature) });
        continue;
      }
      if (fits.has(feature.id) && !MatOps.isIsometry(matrix)) {
        const about = { featureId: feature.id, featureName: feature.name };
        refused.push({ featureId: feature.id, problem: problem('GUSSET_FITTED', about) });
        continue;
      }

      const corners = cornersUnder(feature, matrix);
      if (corners !== null) {
        const kept = renumberCorners(project, transformFeature(feature, matrix), corners);
        if ('problem' in kept) refused.push({ featureId: feature.id, problem: kept.problem });
        continue;
      }

      if (feature.source.kind !== 'shape') continue;

      const result = transformShape(feature.source.shape, matrix);
      if (!result.ok) {
        refused.push({ featureId: feature.id, problem: result.error });
      }
    }
  }

  return refused;
}

function allowanceApplied(feature: Feature): Problem {
  return problem('FOLD_ALLOWANCE_APPLIED', {
    featureId: feature.id,
    featureName: feature.name,
  });
}

/**
 * A captured axis carried with its source. Moving the axis and its glide
 * gives a candidate reflection; it is valid only if mirroring then moving
 * equals moving then mirroring. An uneven scale across a diagonal fails
 * that test: its conjugate is a shear, which a mirror cannot store.
 *
 * Checking the two compositions avoids inverting the scale, including a
 * very small one that is still a valid resize.
 */
function carriedMirror(
  axis: Extract<MirrorAxis, { kind: 'line' }>,
  glideMm: Mm,
  matrix: Mat2x3,
): ReturnType<typeof decomposeGlide> {
  const along = MatOps.applyDirection(matrix, {
    x: Math.cos(axis.angleRad),
    y: Math.sin(axis.angleRad),
  });
  const moved = glideMatrix(
    MatOps.apply(matrix, axis.origin),
    Math.atan2(along.y, along.x),
    glideMm * Vec2Ops.len(along),
  );
  const current = glideMatrix(axis.origin, axis.angleRad, glideMm);
  return MatOps.equals(MatOps.compose(current, matrix), MatOps.compose(matrix, moved))
    ? decomposeGlide(moved)
    : null;
}

function transformFeature(feature: Feature, matrix: Mat2x3, withSource = false): Feature {
  const moved = transformSource(feature, matrix, withSource);
  // A side is left or right of the way the fold runs, which turning the piece
  // over swaps (9.1b): the same half of the leather still moves out.
  if (!isOpened(moved) || !MatOps.isMirrored(matrix)) return moved;
  const { foldAllowance } = moved;
  const side = foldAllowance.side === 'left' ? 'right' : 'left';
  return { ...moved, foldAllowance: { ...foldAllowance, side } };
}

function transformSource(feature: Feature, matrix: Mat2x3, withSource: boolean): Feature {
  // A label transforms through its parameters, exactly as a parametric shape
  // does: it stays a label you can retype, rather than becoming outlines.
  if (feature.kind === 'text-label') {
    const turned = transformTextSource(feature.source, matrix);
    return turned.ok ? { ...feature, source: turned.value } : feature;
  }

  // A dimension has no geometry of its own to move: it is a reading of the
  // places it names, and it re-reads them wherever they end up. Moving one
  // alone is not a refusal — there is simply nothing to move.
  if (feature.kind === 'measurement') return feature;

  if (feature.source.kind === 'path') {
    return {
      ...feature,
      // The source is kept and its path replaced: a moved path is new geometry,
      // but the source around it is the same one (file-format.md §4.3).
      source: {
        ...feature.source,
        path: transformKeepingRoundings(feature.source.path, matrix).path,
      },
    };
  }

  // A **mirror** is the one derived feature with a placement of its own, so a
  // gesture lands in its parameters rather than being ignored. Two ways round,
  // and the difference is what makes a pair behave like an object:
  //
  // - moved **alone**, the axis absorbs the gesture (`T ∘ M`), so the
  //   counterpart goes where it is put and the original stays;
  // - moved **with its source**, the axis travels too (`T ∘ M ∘ T⁻¹`), so the
  //   assembly moves rigidly instead of sliding its halves apart.
  //
  // Either way the result is still a reflection-and-slide, so it can always be
  // said — see `decomposeGlide`.
  if (feature.source.kind === 'derived') {
    const op = feature.source.op;
    if (op.type !== 'mirror') return feature;

    // Only a captured axis absorbs a gesture. A fold-tracked counterpart is
    // placed by its fold, and `refusedTransforms` says so instead.
    if (op.axis.kind !== 'line') return feature;
    const current = glideMatrix(op.axis.origin, op.axis.angleRad, op.glideMm);
    const parts = withSource
      ? carriedMirror(op.axis, op.glideMm, matrix)
      : decomposeGlide(MatOps.compose(current, matrix));
    // Not an isometry — a scale or a shear. Left exactly as it was;
    // `refusedTransforms` is how the reason reaches the user.
    if (parts === null) return feature;

    return {
      ...feature,
      source: {
        ...feature.source,
        // Changed in place, so a newer build's fields on the mirror and its
        // axis stay (file-format.md §4.3).
        op: {
          ...op,
          axis: { ...op.axis, origin: parts.origin, angleRad: parts.angleRad },
          glideMm: parts.glideMm,
        },
      },
    };
  }

  // Only a shape is left: the measurement arm returned above.
  if (feature.source.kind !== 'shape') return feature;

  const result = transformShape(feature.source.shape, matrix);
  // Refused: left exactly as it was, rather than converted behind the user's
  // back. `refusedTransforms` is how the reason reaches them.
  if (!result.ok) return feature;

  return { ...feature, source: { ...feature.source, shape: result.value } };
}

/**
 * The name a new piece takes: `base`, or — while a piece has it — `base 2`,
 * `base 3`, the first number no piece has (X35), so five drawn pockets are
 * five names in Parts, on the sheets and in their captions.
 */
export function freshPieceName(project: Project, base: string): string {
  const taken = new Set(project.parts.map((part) => part.name));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base} ${String(n)}`)) n += 1;
  return `${base} ${String(n)}`;
}

/**
 * A part holding one parametric shape.
 *
 * The closed/open rule is the same product decision `pathPart` makes for drawn
 * geometry, stated once here for parametric shapes: a shape enclosing an area
 * is something to cut out, so it becomes a `cut-contour`; one with two ends is
 * a `marking-line`, because filing it as an outline would put a part in the
 * list that can never be cut.
 */
export function shapePart(
  partId: PartId,
  featureId: FeatureId,
  name: string,
  shape: ParametricShape,
): Part {
  const source = { kind: 'shape', shape } as const;
  const feature: Feature = enclosesArea(shape)
    ? {
        id: featureId,
        kind: 'cut-contour',
        role: 'outer',
        name: 'Outline',
        visible: true,
        locked: false,
        source,
      }
    : {
        id: featureId,
        kind: 'marking-line',
        purpose: 'alignment',
        name: 'Line',
        visible: true,
        locked: false,
        source,
      };

  return { id: partId, name, quantity: 1, features: [feature] };
}

/** Whether a shape bounds an inside. Every new shape must answer this. */
function enclosesArea(shape: ParametricShape): boolean {
  switch (shape.type) {
    case 'rect':
    case 'circle':
      return true;
    case 'arc':
      // Two ends, so there is nothing inside it to cut out.
      return false;
  }
}

/**
 * A part holding one freehand path.
 *
 * A **closed** path becomes a `cut-contour`: an outline with an inside is
 * something to cut out. An **open** one becomes a `marking-line`, because a
 * line with two ends is not an outline, and calling it one would put a part in
 * the list that can never be cut. Drawn paths are the only geometry persisted
 * as coordinates rather than parameters (docs/file-format.md §3.3).
 */
export function pathPart(partId: PartId, featureId: FeatureId, name: string, path: Path): Part {
  const source = { kind: 'path', path } as const;
  const feature: Feature = path.closed
    ? {
        id: featureId,
        kind: 'cut-contour',
        role: 'outer',
        name: 'Outline',
        visible: true,
        locked: false,
        source,
      }
    : {
        id: featureId,
        kind: 'marking-line',
        purpose: 'alignment',
        name: 'Line',
        visible: true,
        locked: false,
        source,
      };

  return { id: partId, name, quantity: 1, features: [feature] };
}

/**
 * A part holding one rectangle.
 *
 * Kept as a named helper because the rectangle tool and a good deal of the test
 * suite read better for it; the behaviour is `shapePart`'s, stated once.
 */
export function rectanglePart(
  partId: PartId,
  featureId: FeatureId,
  name: string,
  shape: Extract<ParametricShape, { type: 'rect' }>,
): Part {
  return shapePart(partId, featureId, name, shape);
}

export function rectShape(
  origin: Vec2,
  width: number,
  height: number,
  radius = 0,
  rotation = 0,
): Extract<ParametricShape, { type: 'rect' }> {
  return { type: 'rect', origin, width, height, radii: Shapes.uniformRadii(radius), rotation };
}

export function arcShape(
  centre: Vec2,
  radius: number,
  startAngle: number,
  sweepAngle: number,
): Extract<ParametricShape, { type: 'arc' }> {
  return { type: 'arc', centre, radius, startAngle, sweepAngle };
}

/**
 * The record stores a radius. The property panel asks for a diameter, because
 * that is the number on a punch — the conversion belongs there, not here.
 */
export function circleShape(
  centre: Vec2,
  radius: number,
): Extract<ParametricShape, { type: 'circle' }> {
  return { type: 'circle', centre, radius };
}

/**
 * A stitch line that follows a cut contour, inset from its edge.
 *
 * The inset is a *relationship*, not a copy: change the outline and this
 * follows. That is the whole point, and it is why there is no command to
 * create a detached stitch line from a path.
 */
export function addStitchLine(
  partId: PartId,
  featureId: FeatureId,
  sourceId: FeatureId,
  distanceMm?: Mm,
  run: Run = { kind: 'whole' },
): Command {
  return {
    label: { action: 'add', name: 'Stitch line' },
    apply: (document) => {
      // The project's stitch margin unless the caller insists (D7, X8). The
      // panel used to hard-code 3.5 mm, so a project set up for 4 mm quietly
      // got 3.5 every time.
      const inset = distanceMm ?? document.project.settings.defaultStitchInsetMm;

      return addDerived(partId, sourceId, {
        id: featureId,
        kind: 'stitch-line',
        name: 'Stitch line',
        visible: true,
        locked: false,
        source: {
          kind: 'derived',
          sourceId,
          op: { type: 'offset', distanceMm: inset, side: 'inward', run },
        },
      }).apply(document);
    },
  };
}

/**
 * A stitch line drawn by hand rather than inset from an outline.
 *
 * The seam of a piece that has no outline yet — the other half of *Stitch +
 * allowance* (4.9), and the way a stitch line is drawn on a part whose edge
 * was drawn freehand.
 */
export function addDrawnStitchLine(
  partId: PartId,
  featureId: FeatureId,
  source: GeometrySource,
): Command {
  return addFeature(partId, drawnStitchLine(featureId, source));
}

/** A drawn stitch line's record, as `addDrawnStitchLine` adds it and an import makes it. */
export function drawnStitchLine(id: FeatureId, source: GeometrySource): Feature {
  return { id, kind: 'stitch-line', name: 'Stitch line', visible: true, locked: false, source };
}

/** Holes along a stitch line, at the pitch of a pricking iron. */
export function addStitchHoles(
  partId: PartId,
  featureId: FeatureId,
  sourceId: FeatureId,
  op?: Partial<Extract<Derivation, { type: 'stitch-holes' }>>,
): Command {
  return {
    label: { action: 'add', name: 'Stitch holes' },
    apply: (document) => {
      // The iron the project is set up for, unless the caller names another.
      const pitchMm = op?.pitchMm ?? document.project.settings.defaultIronPitchMm;

      return addDerived(partId, sourceId, {
        id: featureId,
        kind: 'stitch-hole-set',
        name: 'Stitch holes',
        visible: true,
        locked: false,
        source: {
          kind: 'derived',
          sourceId,
          op: {
            type: 'stitch-holes',
            pitchMm,
            mode: op?.mode ?? 'fit-whole',
            corners: op?.corners ?? 'hole-at-corner',
            ...(op?.ironLabel === undefined ? {} : { ironLabel: op.ironLabel }),
            ...(op?.tooth === undefined ? {} : { tooth: op.tooth }),
            ...clearOfTheEdge(document.project, sourceId, op),
          },
        },
      }).apply(document);
    },
  };
}

/**
 * What a new row of holes starts as: five adjustment holes at 25 mm, the case
 * the 4.7 design left for rows, punched at the 4 mm the Hardware tool starts
 * with. A row has no setting of its own to start from, and a hole set's iron
 * would overlap 4 mm holes at 3.85 mm.
 */
const NEW_ROW = { pitchMm: 25, radiusMm: 2 } as const;

/** Holes punched along a marking line, evenly spaced at a pitch (4.14). */
export function addHoleRow(partId: PartId, featureId: FeatureId, sourceId: FeatureId): Command {
  return addDerived(partId, sourceId, {
    id: featureId,
    kind: 'hole-row',
    name: ROW_NAME,
    visible: true,
    locked: false,
    source: { kind: 'derived', sourceId, op: { type: 'hole-row', ...NEW_ROW } },
  });
}

/**
 * What a new skive band starts as (9.21): 10 mm in from the edge, skived to
 * 0.6 mm. A start the maker edits in Properties, as a row's 25 mm is — no
 * setting holds a skive's width, and what is left depends on the leather.
 */
const NEW_BAND = { widthMm: 10, thicknessLeftMm: 0.6 } as const;

/**
 * A skive band along an outline or a cut-out (9.21, E6): where the leather is
 * thinned, derived from the edge as a stitch line is, so it follows the edge.
 */
export function addSkiveBand(
  partId: PartId,
  featureId: FeatureId,
  sourceId: FeatureId,
  run: Run = { kind: 'whole' },
): Command {
  return addDerived(partId, sourceId, {
    id: featureId,
    kind: 'marking-line',
    purpose: 'skive',
    name: MARKING_NAMES.skive,
    visible: true,
    locked: false,
    source: { kind: 'derived', sourceId, op: { type: 'skive-band', ...NEW_BAND, run } },
  });
}

/**
 * Changes what a derived feature does — the inset, the pitch, the run. A hole
 * the app named is named again with its size (H9).
 */
export function setDerivation(id: FeatureId, op: Derivation): Command {
  return command({ action: 'edit-derivation' }, (document) => {
    const feature = findFeature(document.project, id)?.feature;
    if (
      feature === undefined ||
      feature.kind === 'text-label' ||
      feature.kind === 'measurement' ||
      feature.source.kind !== 'derived'
    )
      return document;
    const candidate: Feature = { ...feature, source: { ...feature.source, op } };
    if (derivationRefusal(document.project, candidate) !== null) return document;
    if ('radiusMm' in op && outgrows(feature, op.radiusMm)) return document;
    const project = withHardwareNames(
      document.project,
      mapFeature(document.project, id, () => candidate),
    );
    const opened =
      feature.source.op.type === 'offset' &&
      feature.source.op.run.kind === 'whole' &&
      project !== document.project;
    return { project: opened ? clearHolesOfTheEdge(project, id) : project };
  });
}

/**
 * The offsets a new hole set along this line starts with (U2): those the
 * caller names, or — where the line is opened on a side and its ends lie on
 * that edge — what clears its end holes of it. Naming one end is the maker's
 * choice, and the other is then left unset.
 */
function clearOfTheEdge(
  project: Project,
  lineId: FeatureId,
  op: Partial<Extract<Derivation, { type: 'stitch-holes' }>> | undefined,
): EndOffsets {
  const { startOffsetMm, endOffsetMm } =
    op?.startOffsetMm === undefined && op?.endOffsetMm === undefined
      ? endOffsetsClearOfTheEdge(project, lineId)
      : op;
  return {
    ...(startOffsetMm === undefined ? {} : { startOffsetMm }),
    ...(endOffsetMm === undefined ? {} : { endOffsetMm }),
  };
}

/**
 * The hole sets along a stitch line just opened on a side, their end holes
 * moved clear of that edge (U2). A set whose offsets the maker chose keeps
 * them, and a file's are never touched: only this act sets them.
 */
function clearHolesOfTheEdge(project: Project, lineId: FeatureId): Project {
  const offsets = endOffsetsClearOfTheEdge(project, lineId);
  if (offsets.startOffsetMm === undefined && offsets.endOffsetMm === undefined) return project;
  const holeSets = project.parts
    .flatMap((part) => part.features)
    .filter((f) => f.source.kind === 'derived' && f.source.sourceId === lineId);
  return holeSets.reduce(
    (p, holes) =>
      mapFeature(p, holes.id, (f) => {
        if (
          f.kind !== 'stitch-hole-set' ||
          f.source.kind !== 'derived' ||
          f.source.op.type !== 'stitch-holes'
        )
          return f;
        const { startOffsetMm, endOffsetMm } = f.source.op;
        if (startOffsetMm !== undefined || endOffsetMm !== undefined) return f;
        return { ...f, source: { ...f.source, op: { ...f.source.op, ...offsets } } };
      }),
    project,
  );
}

/**
 * Adds a derived feature, unless the reference graph would not allow it.
 *
 * The check is here rather than in evaluation so the document is never in a
 * cyclic or incompatible state at all. Evaluation keeps its own cycle guard,
 * which should be unreachable — and unreachable is where the next bug lives.
 */
function addDerived(partId: PartId, _sourceId: FeatureId, feature: Feature): Command {
  return addFeature(partId, feature);
}

export function setProjectName(typed: string): Command {
  const name = cleanName(typed);
  return command({ action: 'rename-project' }, (document) =>
    document.project.name === name ? document : { project: { ...document.project, name } },
  );
}

/**
 * Chooses the paper the project prints on and which way up (6.4a, 7.4a) —
 * **the one place it is decided**, read by the export through `pageSetupFor`.
 *
 * Paper and orientation are one choice, made from one list whose every entry
 * says what it prints ("1 sheet of A4, landscape"), so they are one command and
 * one undo step. Choosing what is already chosen changes nothing, so it earns
 * no history and does not make a clean project unsaved. Every other setting is
 * kept as it was, including one a newer build wrote (5.2).
 */
export function setPageSetup(paper: PaperName, orientation: Orientation): Command {
  return command({ action: 'change-paper' }, (document) => {
    const { settings } = document.project;
    return settings.paper === paper && settings.orientation === orientation
      ? document
      : { project: { ...document.project, settings: { ...settings, paper, orientation } } };
  });
}

export function setPartName(id: PartId, typed: string): Command {
  const name = cleanName(typed);
  return command({ action: 'rename-part' }, (document) => ({
    project: mapPart(document.project, id, (part) => ({ ...part, name })),
  }));
}

export function setPartQuantity(id: PartId, quantity: number): Command {
  return command({ action: 'set-quantity' }, (document) => ({
    project: mapPart(document.project, id, (part) => {
      // A part you cut zero of is a part you should delete instead.
      const cut = Math.max(1, Math.round(quantity));
      // An odd count is no mirrored pair (Q21): it is cut alike again.
      if (part.mirroredPair === true && cut % 2 !== 0) {
        const { mirroredPair: _pair, ...alike } = part;
        return { ...alike, quantity: cut };
      }
      return { ...part, quantity: cut };
    }),
  }));
}

/**
 * Cut a part as a mirrored pair, half with the template turned over (Q21), or
 * alike again. A pair needs an even count, so an odd one rounds up to it: one
 * cut becomes a left and a right.
 */
export function setPartMirroredPair(id: PartId, mirrored: boolean): Command {
  return command({ action: mirrored ? 'cut-mirrored-pair' : 'cut-alike' }, (document) => ({
    project: mapPart(document.project, id, (part) => {
      const { mirroredPair: _pair, ...alike } = part;
      if (!mirrored) return alike;
      const quantity = part.quantity % 2 === 0 ? part.quantity : part.quantity + 1;
      return { ...alike, quantity, mirroredPair: true };
    }),
  }));
}

/**
 * Says which way a piece's grain runs (9.22), in degrees in its own frame, or
 * unsays it with `null`. Stored folded onto `[0, 180)`, since a grain runs
 * both ways.
 */
export function setPartGrain(id: PartId, grainDeg: number | null): Command {
  if (grainDeg !== null && !Number.isFinite(grainDeg)) {
    throw new RangeError(`a grain needs a finite angle, received ${grainDeg}`);
  }
  return command({ action: grainDeg === null ? 'clear-grain' : 'set-grain' }, (document) => ({
    project: mapPart(document.project, id, (part) => {
      const { grainDeg: _said, ...unsaid } = part;
      return grainDeg === null ? unsaid : { ...unsaid, grainDeg: grainDegrees(grainDeg) };
    }),
  }));
}

/**
 * Says how thick a piece's leather is (9.1a, E1), quantised, or unsays it with
 * `null`. Refused at once when it is not more than zero: leather has thickness.
 */
export function setPartThickness(id: PartId, thicknessMm: Mm | null): Command {
  const leatherThicknessMm = thicknessMm === null ? null : quantise(thicknessMm);
  if (leatherThicknessMm !== null && !(leatherThicknessMm > 0)) {
    throw new RangeError(`leather needs a thickness more than zero, received ${thicknessMm}`);
  }
  const action = leatherThicknessMm === null ? 'clear-thickness' : 'set-thickness';
  return command({ action }, (document) => ({
    project: mapPart(document.project, id, (part) => {
      const { leatherThicknessMm: _said, ...unsaid } = part;
      return leatherThicknessMm === null ? unsaid : { ...unsaid, leatherThicknessMm };
    }),
  }));
}

function mapPart(project: Project, id: PartId, update: (part: Part) => Part): Project {
  const found = project.parts.find((part) => part.id === id);
  if (found === undefined) return project;
  const updated = update(found);
  if (sameValue(found, updated)) return project;
  return { ...project, parts: project.parts.map((part) => (part === found ? updated : part)) };
}

/**
 * Whether an edited piece or feature says just what it said before, so that
 * setting what is already set is no edit and earns no undo step.
 *
 * Asked only of what a command rebuilt, never of the project: what it left alone
 * is the very object it was, answered at once, and a real change is met within
 * the first field or so. Only a path rebuilt exactly as it was is read through.
 */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const [before, after] = [a as Record<string, unknown>, b as Record<string, unknown>];
  const keys = Object.keys(before);
  return (
    keys.length === Object.keys(after).length &&
    keys.every((key) => Object.hasOwn(after, key) && sameValue(before[key], after[key]))
  );
}

/**
 * Edits one feature, **refusing a locked one** (S7).
 *
 * Refusing here rather than at each call site is deliberate: a command added
 * later that forgets to think about the lock gets the safe answer. The two
 * that genuinely may touch a locked feature — hiding it and unlocking it — set
 * its flag through `withFlag` instead, never through here. The same reasoning
 * as the draw commit boundary in 4.3a: an invariant every caller has to
 * remember is one that eventually gets forgotten.
 *
 * Returns the project unchanged when refused; `lockRefusal` is how the reason
 * reaches the user.
 */
function mapFeature(
  project: Project,
  id: FeatureId,
  update: (feature: Feature) => Feature,
): Project {
  if (lockRefusal(project, [id]) !== null) return project;

  // Nothing to edit is not an edit. Without this the project object would be
  // rebuilt anyway and the store, which decides by identity, would push an
  // undo entry for a command that changed nothing — "Undo Rename" with no
  // rename behind it.
  const found = project.parts.flatMap((part) => part.features).find((feature) => feature.id === id);
  if (found === undefined) return project;

  // An update that says what the feature already says is not an edit either:
  // a command that refuses by returning its input — `setShape` on a derived
  // feature, for one — or that sets the name or type it already has.
  const updated = update(found);
  if (sameValue(found, updated)) return project;

  return {
    ...project,
    parts: project.parts.map((part) =>
      part.features.some((feature) => feature.id === id)
        ? {
            ...part,
            features: part.features.map((feature) => (feature.id === id ? updated : feature)),
          }
        : part,
    ),
  };
}

/**
 * Where the leather bends rather than being cut.
 *
 * The name carries the direction because the canvas cannot: `ROLE_STROKES` is
 * keyed by layer role, so a mountain and a valley both draw dash-dot green, and
 * a cardholder with three folds needs them told apart somewhere. The parts list
 * is that somewhere. It is a default, not a derived label — renaming still
 * works.
 */
export function addFoldLine(
  partId: PartId,
  featureId: FeatureId,
  source: GeometrySource,
  direction: FoldLine['direction'] = 'valley',
): Command {
  return addFeature(partId, foldLine(featureId, source, direction));
}

/** A fold's record, as `addFoldLine` adds it and an import makes it. */
export function foldLine(
  id: FeatureId,
  source: GeometrySource,
  direction: FoldLine['direction'],
): Feature {
  return {
    id,
    kind: 'fold-line',
    direction,
    name: `Fold (${direction})`,
    visible: true,
    locked: false,
    source,
  };
}

/** How far a new dimension sits off what it measures, before anyone moves it. */
export const DEFAULT_DIMENSION_OFFSET_MM = 8;

/**
 * A dimension between two places on the drawing.
 *
 * Both ends are **anchors** — durable places defined by a feature's
 * parameters, not coordinates (ADR 0010). That is what lets the number keep
 * meaning the same thing while the drawing changes around it, and it is the
 * whole reason this is worth more than a typed label.
 *
 * The measurement joins the part of its **first** reference, because a
 * dimension belongs to the piece it is about.
 */
export function addMeasurement(
  featureId: FeatureId,
  measure: MeasureKind,
  a: MeasureRef,
  b: MeasureRef,
  offsetMm: Mm = DEFAULT_DIMENSION_OFFSET_MM,
  precision: 0 | 1 | 2 = 1,
): Command {
  return {
    label: { action: 'add-dimension' },
    apply: (document) => {
      const home = findFeature(document.project, a.featureId);
      if (home === null || findFeature(document.project, b.featureId) === null) return document;

      const feature: Feature = {
        id: featureId,
        kind: 'measurement',
        name: 'Dimension',
        visible: true,
        locked: false,
        source: { kind: 'measurement', measure, a, b, offsetMm, precision },
      };

      return addFeature(home.part.id, feature).apply(document);
    },
  };
}

/**
 * A piece's overall size (Q15): its width above it and its height to its left,
 * each between corners of the box its outline fills — so a 97 × 67 panel with
 * rounded corners reads 97 × 67, which no two of its corners are apart. Both
 * in one undoable step, as the maker asked for them together.
 */
export function addOverallSize(
  featureId: FeatureId,
  widthId: FeatureId,
  heightId: FeatureId,
): Command {
  const corner = (x: 'min' | 'max', y: 'min' | 'max'): ExtentRef => ({
    kind: 'extent',
    featureId,
    x,
    y,
  });
  const width = addMeasurement(widthId, 'horizontal', corner('min', 'max'), corner('max', 'max'));
  const height = addMeasurement(heightId, 'vertical', corner('min', 'min'), corner('min', 'max'));
  return command({ action: 'add-overall-size' }, (document) => height.apply(width.apply(document)));
}

/** Moves a dimension line off the geometry, or changes what it shows. */
export function setMeasurement(
  id: FeatureId,
  change: { readonly offsetMm?: Mm; readonly precision?: 0 | 1 | 2 },
): Command {
  return command({ action: 'edit-dimension' }, (document) => ({
    project: mapFeature(document.project, id, (feature) =>
      feature.kind === 'measurement'
        ? {
            ...feature,
            source: {
              ...feature.source,
              offsetMm: change.offsetMm ?? feature.source.offsetMm,
              precision: change.precision ?? feature.source.precision,
            },
          }
        : feature,
    ),
  }));
}

/**
 * Why a seam allowance cannot be grown from this feature, or `null`.
 *
 * Pure and shared with the interface, so the panel's button is disabled by the
 * same question the command refuses with (ADR 0013).
 */
export function allowanceRefusal(project: Project, stitchId: FeatureId): Problem | null {
  const found = findFeature(project, stitchId);
  if (found === null) return problem('FEATURE_MISSING', { featureId: stitchId });

  const { part, feature } = found;
  if (feature.kind !== 'stitch-line') {
    return problem('NOT_DERIVED', { featureId: feature.id, featureName: feature.name });
  }

  // A piece cut to an outline has its allowance already — the leather between
  // the edge and the stitching — and the bar ticks it (U6). Said first, so it
  // is the one reason whether the stitching is closed or open.
  const outer = part.features.find((f) => f.kind === 'cut-contour' && f.role === 'outer');
  if (outer !== undefined) {
    return problem('PART_ALREADY_HAS_OUTER', {
      featureId: feature.id,
      featureName: feature.name,
      partName: part.name,
      outerName: outer.name,
      allowance: true,
    });
  }

  // Everything else the compatibility table has to say — the run must be
  // whole, the line must be closed — is asked by building the candidate and
  // handing it to the same check the loader uses (S4, S5, S6). One question,
  // one answer, wherever it is asked from.
  const candidate = allowanceFeature('probe' as FeatureId, stitchId, 1);
  return derivationRefusal(project, candidate) ?? additionRefusal(project, part.id, candidate);
}

/**
 * The cut edge of a piece, grown outward from the stitching that defines it.
 *
 * The other direction of one relationship (§3.4): a stitch line **inset** from
 * an outline is the common case; this is the one for when the *inside*
 * dimension is what matters — a pocket that has to take a card is specified by
 * its opening, and the edge is whatever leaves the allowance outside the seam.
 *
 * **Linked, not baked.** The edge is an ordinary derived feature, so editing
 * the opening — its size, its position — or retyping the allowance moves it,
 * and the file stores the relationship rather than one coordinate of the
 * result. The drawing mode and this action build the same derivation; there is
 * deliberately no second seam-allowance model.
 */
export function addAllowance(
  partId: PartId,
  featureId: FeatureId,
  stitchId: FeatureId,
  allowanceMm?: Mm,
): Command {
  return {
    label: { action: 'add-seam-allowance' },
    apply: (document) => {
      if (allowanceRefusal(document.project, stitchId) !== null) return document;

      // One number serves both directions, so the project's stitch margin is
      // the allowance too (X8). The field keeps its name; the panel calls it
      // *Edge margin*, which reads correctly from either end.
      const allowance = allowanceMm ?? document.project.settings.defaultStitchInsetMm;

      return addFeature(partId, allowanceFeature(featureId, stitchId, allowance)).apply(document);
    },
  };
}

/**
 * A new part dimensioned from its opening: a drawn stitch line, and its edge.
 *
 * One command and one undo step, because the two are one thought. The stitch
 * line is the **root** — it is what the maker drew and what they will retype —
 * and the outline follows it, which is the first part in the product whose
 * edge is derived rather than drawn.
 */
export function addAllowancePart(
  partId: PartId,
  stitchId: FeatureId,
  outlineId: FeatureId,
  source: GeometrySource,
  allowanceMm?: Mm,
  leatherThicknessMm?: Mm,
): Command {
  return {
    label: { action: 'add', name: 'Pocket' },
    apply: (document) => {
      const allowance = allowanceMm ?? document.project.settings.defaultStitchInsetMm;

      const part: Part = {
        id: partId,
        name: freshPieceName(document.project, 'Pocket'),
        quantity: 1,
        ...(leatherThicknessMm === undefined ? {} : { leatherThicknessMm }),
        features: [
          {
            id: stitchId,
            kind: 'stitch-line',
            name: 'Stitch line',
            visible: true,
            locked: false,
            source,
          },
          allowanceFeature(outlineId, stitchId, allowance),
        ],
      };

      // Built whole and added whole: a part with a stitch line and no edge is
      // not a state this command should be able to leave behind.
      return { project: { ...document.project, parts: [...document.project.parts, part] } };
    },
  };
}

/** The derivation both ways in share, so they cannot drift apart. */
function allowanceFeature(featureId: FeatureId, stitchId: FeatureId, allowanceMm: Mm): Feature {
  return {
    id: featureId,
    kind: 'cut-contour',
    role: 'outer',
    name: 'Outline',
    visible: true,
    locked: false,
    source: {
      kind: 'derived',
      sourceId: stitchId,
      // Whole run only: an outline has to enclose the part, and a run between
      // two anchors does not (`allowance-needs-whole-run`).
      op: { type: 'offset', distanceMm: allowanceMm, side: 'outward', run: { kind: 'whole' } },
    },
  };
}

/**
 * A hole cut out of a part — a card slot, a thumb scoop, a buckle window.
 *
 * An inner contour, so it is cut like the outline and counted as a cut
 * (§3.1), and so the part's material is the leather **outside** it: a stitch
 * line round a cut-out runs away from the hole (D6).
 *
 * Refused if it does not enclose an area (S6): a shape with two ends cuts
 * nothing. `additionRefusal` is how the reason reaches the user.
 */
export function addCutOut(partId: PartId, featureId: FeatureId, source: GeometrySource): Command {
  return addFeature(partId, cutOut(featureId, source));
}

/** A cut-out's record, as `addCutOut` adds it and an import makes it. */
export function cutOut(id: FeatureId, source: GeometrySource): Feature {
  return {
    id,
    kind: 'cut-contour',
    role: 'inner',
    name: 'Cut-out',
    visible: true,
    locked: false,
    source,
  };
}

/** A printed guide — glue areas, alignment, logo placement. Never cut. */
export function addMarkingLine(
  partId: PartId,
  featureId: FeatureId,
  source: GeometrySource,
  purpose: MarkingLine['purpose'] = 'alignment',
): Command {
  return addFeature(partId, markingLine(featureId, source, purpose));
}

/** A marking's record, as `addMarkingLine` adds it and an import makes it. */
export function markingLine(
  id: FeatureId,
  source: GeometrySource,
  purpose: MarkingLine['purpose'],
): Feature {
  return {
    id,
    kind: 'marking-line',
    purpose,
    name: MARKING_NAMES[purpose],
    visible: true,
    locked: false,
    source,
  };
}

const MARKING_NAMES: Readonly<Record<MarkingLine['purpose'], string>> = {
  'glue-area': 'Glue area',
  alignment: 'Alignment',
  logo: 'Logo',
  skive: 'Skive',
  other: 'Marking line',
};

/**
 * A hole punched for hardware.
 *
 * Takes a **radius**, like every other circle in the model. The panel and the
 * tool ask the user for a diameter and halve it before they get here, because
 * the punch is stamped with a diameter and the record holds one number.
 *
 * With `fastener`, the hole is for that piece of hardware from the start and
 * named after it (9.3b), in the one step; what `setFastener` refuses is a
 * `RangeError` here too.
 */
export function addHardwareHole(
  partId: PartId,
  featureId: FeatureId,
  centre: Vec2,
  radiusMm: Mm,
  hardwareType: HardwareHole['hardwareType'] = 'rivet',
  fastener?: Fastener,
): Command {
  const said = fastener === undefined ? undefined : saidFastener(fastener, radiusMm);
  return addFeature(partId, {
    id: featureId,
    kind: 'hardware-hole',
    hardwareType,
    ...(said === undefined ? {} : { fastener: said }),
    name: said?.name ?? holeName(hardwareType, radiusMm),
    visible: true,
    locked: false,
    source: { kind: 'shape', shape: circleShape(centre, radiusMm) },
  });
}

/**
 * How big a new label is, in millimetres.
 *
 * Small enough to sit inside a panel, large enough to read on a printed
 * template. A project setting when defaults move there in slice 4.3 (X8); a
 * constant until then, rather than a number typed in three places.
 */
export const DEFAULT_LABEL_SIZE_MM: Mm = 3;

/**
 * Free text printed on the template.
 *
 * The words live in the source, like a hardware hole's position lives in its
 * circle: moving, turning and scaling then work on a label without any of them
 * needing to know what a label is.
 *
 * Blank text is refused rather than stored — an empty label is invisible on
 * screen and on paper, and a feature nobody can see or select is a way to lose
 * work.
 */
export function addTextLabel(
  partId: PartId,
  featureId: FeatureId,
  at: Vec2,
  text = 'Text',
  sizeMm: Mm = DEFAULT_LABEL_SIZE_MM,
): Command {
  const words = text.trim();

  return command(
    words === '' ? { action: 'add-label' } : { action: 'add', name: words },
    (document) => {
      if (words === '' || !(sizeMm > 0)) return document;

      return {
        project: mapPart(document.project, partId, (part) => ({
          ...part,
          features: [
            ...part.features,
            {
              id: featureId,
              kind: 'text-label',
              name: words,
              visible: true,
              locked: false,
              source: { kind: 'text', text: words, at, sizeMm, rotationRad: 0 },
            },
          ],
        })),
      };
    },
  );
}

/**
 * Retypes a label.
 *
 * The feature's name follows the words, because a label in the parts list that
 * says "Text" while the canvas says "fold here" is a list you stop reading.
 */
export function setLabelText(id: FeatureId, text: string): Command {
  const words = text.trim();

  return command({ action: 'edit-label' }, (document) => {
    if (words === '') return document;

    return {
      project: mapFeature(document.project, id, (feature) =>
        feature.kind === 'text-label'
          ? { ...feature, name: words, source: { ...feature.source, text: words } }
          : feature,
      ),
    };
  });
}

/** Resizes a label, in millimetres, like everything else that can be printed. */
export function setLabelSize(id: FeatureId, sizeMm: Mm): Command {
  return command({ action: 'resize-label' }, (document) => {
    if (!(sizeMm > 0)) return document;

    return {
      project: mapFeature(document.project, id, (feature) =>
        feature.kind === 'text-label'
          ? { ...feature, source: { ...feature.source, sizeMm } }
          : feature,
      ),
    };
  });
}

/**
 * Changes a feature's own parameters — the ones that are not its geometry.
 *
 * A fold's direction, a marking line's purpose, a hole's hardware type: each is
 * a single field on a single kind, and each would otherwise be its own
 * near-identical command. The `kind` is passed so the update cannot be applied
 * to the wrong variant, and the label is passed so undo says what happened
 * rather than "Edit feature".
 */
function setFeatureField<K extends Feature['kind']>(
  id: FeatureId,
  kind: K,
  label: HistoryLabel,
  update: (feature: Extract<Feature, { kind: K }>) => Extract<Feature, { kind: K }>,
): Command {
  return command(label, (document) => ({
    project: mapFeature(document.project, id, (feature) =>
      feature.kind === kind ? update(feature as Extract<Feature, { kind: K }>) : feature,
    ),
  }));
}

export function setFoldDirection(id: FeatureId, direction: FoldLine['direction']): Command {
  return setFeatureField(id, 'fold-line', { action: 'change-fold-direction' }, (fold) => ({
    ...fold,
    direction,
  }));
}

/**
 * Says which piece a fold folds with, which of the two is outside, and what
 * lies between them (9.1a, E3); undefined unsays it. What lies between is
 * quantised. Refused, changing nothing, for a piece that is not in the project
 * or is the fold's own.
 */
export function setFoldNesting(id: FeatureId, nesting: FoldNesting | undefined): Command {
  if (nesting !== undefined && !(Number.isFinite(nesting.betweenMm) && nesting.betweenMm >= 0)) {
    throw new RangeError(
      `what a fold closes round must be zero or more, received ${nesting.betweenMm}`,
    );
  }
  const label = { action: 'change-fold-nesting' } as const;
  if (nesting === undefined) {
    return setFeatureField(id, 'fold-line', label, (fold) => {
      const { nesting: _dropped, ...rest } = fold;
      return rest;
    });
  }
  const said = { ...nesting, betweenMm: quantise(nesting.betweenMm) };
  const set = setFeatureField(id, 'fold-line', label, (fold) => ({ ...fold, nesting: said }));
  return command(label, (document) => {
    const other = document.project.parts.find((part) => part.id === nesting.otherPartId);
    if (other === undefined || other.features.some((f) => f.id === id)) return document;
    return set.apply(document);
  });
}

/**
 * Says which ring or buckle a fold goes round (9.39): its name, how wide it is
 * inside, and how thick its wire is; undefined unsays it. The name is cleaned
 * and both sizes quantised. A counterpart's is its original's (ADR 0012), so is
 * not set on it.
 *
 * A blank name, or a size no file can hold, is a `RangeError`: the fields that
 * ask for them say why first. One the leather is too wide for is not: that is
 * the maker's to weigh, and `STRAP_TOO_WIDE` says it.
 */
export function setFoldHardware(id: FeatureId, holds: FoldHardware | undefined): Command {
  const label = { action: 'change-fold-hardware' } as const;
  if (holds === undefined) {
    return setFeatureField(id, 'fold-line', label, (fold) => {
      if (isCounterpart(fold) || fold.holds === undefined) return fold;
      const { holds: _dropped, ...rest } = fold;
      return rest;
    });
  }
  if (!isHardwareName(holds.name)) {
    throw new RangeError('what a fold goes round needs a name, received a blank one');
  }
  for (const [what, mm] of [
    ['wide inside', holds.insideMm],
    ['thick', holds.thicknessMm],
  ] as const) {
    if (!isHardwareWidth(mm)) {
      throw new RangeError(
        `what a fold goes round must be more than nothing and at most ${COORDINATE_LIMIT_MM} mm ${what}, received ${mm}`,
      );
    }
  }
  const said: FoldHardware = {
    ...holds,
    name: cleanName(holds.name),
    insideMm: quantise(holds.insideMm),
    thicknessMm: quantise(holds.thicknessMm),
  };
  return setFeatureField(id, 'fold-line', label, (fold) =>
    isCounterpart(fold) ? fold : { ...fold, holds: said },
  );
}

/** What a pocket holds (9.14b); undefined takes the requirement away. */
export function setPocketRequirement(id: FeatureId, holds: PocketRequirement | undefined): Command {
  return setFeatureField(id, 'stitch-line', { action: 'change-pocket-requirement' }, (stitch) => {
    if (holds === undefined) {
      const { holds: _dropped, ...rest } = stitch;
      return rest;
    }
    return { ...stitch, holds };
  });
}

export function setMarkingPurpose(id: FeatureId, purpose: MarkingLine['purpose']): Command {
  return setFeatureField(id, 'marking-line', { action: 'change-marking-purpose' }, (mark) => ({
    ...mark,
    purpose,
  }));
}

/** What a hole is for. A counterpart's is its original's (ADR 0012), so is not set on it. */
export function setHardwareType(
  id: FeatureId,
  hardwareType: HardwareHole['hardwareType'],
): Command {
  return command({ action: 'change-hardware-type' }, (document) =>
    withHardware(document, id, (hole) =>
      hole.kind === 'hardware-hole' && hole.hardwareType !== hardwareType
        ? { ...hole, hardwareType }
        : hole,
    ),
  );
}

/**
 * Says which piece of hardware a hole, or each hole of a row, is for, and how
 * wide it is across its widest part (9.3a); undefined unsays it. The name is
 * cleaned and the width quantised. A counterpart's is its original's
 * (ADR 0012), so is not set on it.
 *
 * A blank name, a width no file can hold, or a **new** width narrower than the
 * hole, is a `RangeError`: the fields that ask for them say why first.
 */
export function setFastener(id: FeatureId, fastener: Fastener | undefined): Command {
  const label = { action: 'change-fastener' } as const;
  if (fastener === undefined) {
    return command(label, (document) =>
      withHardware(document, id, (hole) => {
        if (hole.fastener === undefined) return hole;
        const { fastener: _dropped, ...rest } = hole;
        return rest;
      }),
    );
  }

  const said = cleanFastener(fastener);
  const { widthMm } = said;
  return command(label, (document) =>
    withHardware(document, id, (hole) => {
      const next = { ...hole, fastener: said };
      // A new width is held to the hole; a new name over the width it has is not.
      const had = hole.fastener?.widthMm;
      if (had !== undefined && approxEq(quantise(had), widthMm)) return next;
      const radiusMm = punchRadius(hole);
      if (radiusMm !== null) refuseNarrower(widthMm, radiusMm);
      return next;
    }),
  );
}

/** Hardware as a hole keeps it: its name cleaned and its width quantised. */
function cleanFastener(fastener: Fastener): Fastener {
  if (!isHardwareName(fastener.name)) {
    throw new RangeError('hardware needs a name, received a blank one');
  }
  if (!isHardwareWidth(fastener.widthMm)) {
    throw new RangeError(
      `hardware must be wider than nothing and at most ${COORDINATE_LIMIT_MM} mm, received ${fastener.widthMm}`,
    );
  }
  return { ...fastener, name: cleanName(fastener.name), widthMm: quantise(fastener.widthMm) };
}

function refuseNarrower(widthMm: Mm, radiusMm: Mm): void {
  if (fastenerCovers(widthMm, radiusMm)) return;
  throw new RangeError(
    `hardware must be at least as wide as its ${radiusMm * 2} mm hole, received ${widthMm}`,
  );
}

/** `cleanFastener`, for a hole of this radius that is made with it. */
function saidFastener(fastener: Fastener, radiusMm: Mm): Fastener {
  const said = cleanFastener(fastener);
  refuseNarrower(said.widthMm, radiusMm);
  return said;
}

/** One piece of the maker's hardware, whole: what it is, and the hole it needs. */
interface HardwareChoice {
  readonly hardwareType: HardwareHole['hardwareType'];
  readonly radiusMm: Mm;
  readonly fastener: Fastener;
}

/**
 * Makes a hole, or each hole of a row, the one a piece of hardware needs: its
 * type, its size and what it is for, in one step (9.3b), so no order of the
 * three is refused on the way. A row has no type to change. A counterpart's is
 * its original's (ADR 0012), so is not set on it.
 */
export function takeHardware(id: FeatureId, choice: HardwareChoice): Command {
  const radiusMm = quantise(choice.radiusMm);
  if (!(radiusMm > 0)) {
    throw new RangeError(`a hole needs a radius above zero, received ${choice.radiusMm}`);
  }
  const fastener = saidFastener(choice.fastener, radiusMm);
  return command({ action: 'change-fastener' }, (document) =>
    withHardware(document, id, (hole) => {
      const sized = withPunch(hole, radiusMm);
      return sized.kind === 'hardware-hole'
        ? { ...sized, hardwareType: choice.hardwareType, fastener }
        : { ...sized, fastener };
    }),
  );
}

/** A hole punched with another size, where it is: `punchRadius`, written back. */
function withPunch(hole: PunchedFeature, radiusMm: Mm): PunchedFeature {
  const { source } = hole;
  switch (source.kind) {
    case 'shape':
      return source.shape.type === 'circle'
        ? { ...hole, source: { ...source, shape: { ...source.shape, radius: radiusMm } } }
        : hole;
    case 'path': {
      // A counterpart frozen: the circle it drew, which a new size makes a circle again.
      const [only] = source.path.segments;
      return only?.kind === 'arc'
        ? { ...hole, source: { kind: 'shape', shape: circleShape(only.centre, radiusMm) } }
        : hole;
    }
    case 'derived':
      return source.op.type === 'hole-row' || source.op.type === 'from-edge'
        ? { ...hole, source: { ...source, op: { ...source.op, radiusMm } } }
        : hole;
    default:
      return hole;
  }
}

/**
 * Says that a hole's hardware is counted with another hole (9.38), as one snap
 * through a flap and a body is; or that it is counted by itself again. A
 * counterpart's answer is its original's (ADR 0012), so is not set on it.
 */
export function setCountedElsewhere(id: FeatureId, elsewhere: boolean): Command {
  return command({ action: elsewhere ? 'count-with-another' : 'count-by-itself' }, (document) =>
    withHardware(document, id, (hole) => {
      if (hole.kind !== 'hardware-hole' || (hole.countedElsewhere === true) === elsewhere) {
        return hole;
      }
      const { countedElsewhere: _was, ...counted } = hole;
      return elsewhere ? { ...counted, countedElsewhere: true } : counted;
    }),
  );
}

/**
 * Whether a hole given this radius would be **newly** wider than the hardware it
 * says. One that is already, as a file may say, is still moved and spaced.
 */
function outgrows(feature: Feature, radiusMm: Mm): boolean {
  if (!isPunched(feature) || feature.fastener === undefined) return false;
  const now = punchRadius(feature);
  if (now !== null && approxEq(now, radiusMm)) return false;
  return !fastenerCovers(feature.fastener.widthMm, radiusMm);
}

/** Changes what an original hole or row is for, and the names that say it (H9). */
function withHardware(
  document: Document,
  id: FeatureId,
  update: (hole: PunchedFeature) => PunchedFeature,
): Document {
  const project = mapFeature(document.project, id, (feature) =>
    isPunched(feature) && !isCounterpart(feature) ? update(feature) : feature,
  );
  return project === document.project
    ? document
    : { project: withHardwareNames(document.project, project) };
}

function isCounterpart(feature: Feature): boolean {
  return feature.source.kind === 'derived' && feature.source.op.type === 'mirror';
}

/** What to do with the features that depend on the ones being deleted. */
export type DeleteResolution = 'delete-dependents' | 'freeze-dependents';

export interface PlannedDependent {
  readonly featureId: FeatureId;
  readonly name: string;
  readonly kind: FeatureKind;
  readonly partId: PartId;
  readonly partName: string;
  /** Follows one of the deleted features itself, rather than through another. */
  readonly direct: boolean;
  /**
   * Could be kept as drawn geometry. Only a direct dependent that has a drawn
   * form and currently resolves: a hole set exists only as holes along a line,
   * and a feature that fails to build has no geometry to keep.
   */
  readonly freezable: boolean;
  /**
   * Still there if the maker keeps what can be kept: frozen itself, or following
   * something that is. A dimension measuring a deleted line is not.
   */
  readonly staysIfKept: boolean;
}

/**
 * An outline whose length something being deleted decides: a fold's allowance
 * (9.1b), or the seam it is fitted to as a gusset (9.1c).
 */
export interface PlannedAllowance {
  readonly from: 'fold' | 'seam';
  readonly featureId: FeatureId;
  readonly name: string;
  readonly partId: PartId;
  readonly partName: string;
  /** Could be kept as long as it is now, as drawn geometry; if not, it goes back as drawn. */
  readonly freezable: boolean;
}

export interface DeletePlan {
  /** The requested features that exist, in document order. */
  readonly requested: readonly FeatureId[];
  /**
   * The outlines that lose their fold, or the seam they are fitted to. Neither
   * choice deletes one, nor what follows it: it is drawn without it, and only
   * its length is at stake.
   */
  readonly allowances: readonly PlannedAllowance[];
  readonly dependents: readonly PlannedDependent[];
  readonly seams: readonly {
    readonly seamId: string;
    readonly aPartName?: string;
    readonly bPartName?: string;
    /** Still sewn if the maker keeps what can be kept: both its hole sets stay, and its corners. */
    readonly staysIfKept: boolean;
  }[];
}

/**
 * What deleting `ids` would touch — the one answer the dialog and the command
 * share (ADR 0009). Pure.
 */
export function planDelete(project: Project, ids: Iterable<FeatureId>): DeletePlan {
  const wanted = new Set(ids);
  const planned = (from: PlannedAllowance['from'], id: FeatureId, kept: Project | null) => {
    const { part, feature } = findFeature(project, id)!;
    const about = { featureId: id, name: feature.name, partId: part.id, partName: part.name };
    return { from, ...about, freezable: kept !== null };
  };
  const allowances = [
    ...openedAtAny(project, wanted).map((outline) =>
      planned('fold', outline.id, withOpeningKept(project, outline)),
    ),
    ...fitsLosing(project, goingWith(project, wanted)).map(({ outline, seam }) =>
      planned('seam', outline.id, withFitKept(project, seam)),
    ),
  ];
  return { ...planWithoutAllowances(settled(project, wanted, 'keep'), wanted), allowances };
}

/** Whether a delete changes nothing beyond what was asked for, so there is nothing to ask. */
export function takesNothingElse(plan: DeletePlan): boolean {
  return plan.allowances.length + plan.dependents.length + plan.seams.length === 0;
}

/** What is being deleted and everything that depends on it. */
function goingWith(project: Project, ids: ReadonlySet<FeatureId>): ReadonlySet<FeatureId> {
  return new Set([...ids, ...dependentsOf(project, ids)]);
}

/**
 * The project with every outline opened at a fold being deleted settled, so
 * that nothing depends on the fold through one: kept as long as it is where
 * that can be done and is asked for, and otherwise back as it was drawn. The
 * same for a gusset fitted to a seam that loses a side: one that is not kept
 * goes back with its seam.
 */
function settled(
  project: Project,
  ids: ReadonlySet<FeatureId>,
  allowance: 'keep' | 'remove',
): Project {
  const without = openedAtAny(project, ids).reduce(
    (from, outline) =>
      (allowance === 'keep' ? withOpeningKept(from, outline) : null) ??
      withOpeningRemoved(from, outline),
    project,
  );
  if (allowance === 'remove') return without;
  const losing = new Set(fitsLosing(without, goingWith(without, ids)).map(({ seam }) => seam.id));
  return withFitsKept(without, (seam) => !losing.has(seam.id));
}

function planWithoutAllowances(
  project: Project,
  wanted: ReadonlySet<FeatureId>,
): Omit<DeletePlan, 'allowances'> {
  const entries = project.parts.flatMap((part) =>
    part.features.map((feature) => ({ part, feature })),
  );
  const requested = entries.filter((e) => wanted.has(e.feature.id)).map((e) => e.feature.id);
  const requestedSet = new Set(requested);

  const dependentIds = dependentsOf(project, requested);
  const touched = seamsDependingOn(project, [...requested, ...dependentIds]);
  /** The seams, once it is known what stays when the maker keeps what they can. */
  const seamsWith = (kept: Project): DeletePlan['seams'] => {
    const sewn = new Set(kept.seams?.map((seam) => seam.id));
    return touched.map((seam) => ({ ...named(seam), staysIfKept: sewn.has(seam.id) }));
  };
  const named = (seam: (typeof touched)[number]) => {
    const a = entries.find((e) => e.feature.id === seam.a.holeSetId)?.part.name;
    const b = entries.find((e) => e.feature.id === seam.b.holeSetId)?.part.name;
    return {
      seamId: seam.id,
      ...(a === undefined ? {} : { aPartName: a }),
      ...(b === undefined ? {} : { bPartName: b }),
    };
  };
  if (dependentIds.length === 0) {
    return {
      requested,
      dependents: [],
      seams: seamsWith(applyOutcome(project, { gone: requestedSet, frozen: new Map() })),
    };
  }

  const resolved = new Map(
    evaluate(project)
      .parts.flatMap((part) => part.features)
      .map((entry) => [entry.feature.id, entry] as const),
  );

  const planned = dependentIds.map((id): Omit<PlannedDependent, 'staysIfKept'> => {
    const { part, feature } = entries.find((e) => e.feature.id === id)!;
    const direct = feature.source.kind === 'derived' && requestedSet.has(feature.source.sourceId);
    return {
      featureId: id,
      name: feature.name,
      kind: feature.kind,
      partId: part.id,
      partName: part.name,
      direct,
      // A measurement is never freezable, for the reason a hole set is not:
      // there is no drawn form to keep. Worse, a frozen dimension is a number
      // that no longer means anything — the stale label this feature exists to
      // replace. A counterpart losing its fold is freezable without being
      // `direct`: it depends on the fold through the references edge.
      freezable:
        withCapturedAxis(project, feature, requestedSet) !== null ||
        (direct &&
          !isHolesAlongALine(feature.kind) &&
          feature.kind !== 'measurement' &&
          resolved.get(id)?.ok === true),
    };
  });

  const kept = keepDependents(project, requested, planned, resolved);
  const dependents = planned.map((d) => ({ ...d, staysIfKept: !kept.gone.has(d.featureId) }));
  return { requested, dependents, seams: seamsWith(applyOutcome(kept.project, kept)) };
}

/**
 * Why deleting `ids` would refuse, or `null` — asked first by the Delete key,
 * the panel and the right-click menu (8.8), so none of them offers a delete
 * that was never going to happen (X1, ADR 0013).
 *
 * S7, over the cascade rather than only the request: deleting an outline would
 * delete or freeze the stitch line that follows it, and if *that* is locked
 * the user pinned it down precisely so this could not happen to it.
 */
export function deleteRefusal(project: Project, ids: Iterable<FeatureId>): Problem | null {
  const plan = planDelete(project, ids);
  return lockRefusal(project, [
    ...plan.requested,
    ...plan.allowances.map((a) => a.featureId),
    ...plan.dependents.map((d) => d.featureId),
  ]);
}

/**
 * Deletes a part and its features.
 *
 * Planned exactly like `deleteFeatures`: anything outside the part that depends
 * on its features needs a resolution first. An empty part simply goes.
 */
export function deletePart(partId: PartId, resolution?: DeleteResolution): Command {
  return {
    label: { action: 'delete-part' },
    labelFor: (document) => {
      const part = document.project.parts.find((p) => p.id === partId);
      if (part === undefined) return { action: 'delete-part' };
      const ids = part.features.map((f) => f.id);
      return deleteLabel(document.project, ids, resolution, part.name);
    },
    apply: (document) => {
      const part = document.project.parts.find((p) => p.id === partId);
      if (part === undefined) return document;

      const outcome = resolveDelete(
        document.project,
        part.features.map((f) => f.id),
        resolution,
      );
      if (outcome === null) return document;

      const project = applyOutcome(outcome.project, outcome);
      return { project: { ...project, parts: project.parts.filter((p) => p.id !== partId) } };
    },
  };
}

/**
 * Whether a part is showing.
 *
 * Derived from its features rather than stored: a part is hidden when nothing
 * in it is visible. No `Part.visible` field means no format version and no
 * migration for what is a view convenience.
 *
 * **The cost, stated rather than hidden:** hiding a whole part and showing it
 * again forgets which single features were hidden beforehand. If that turns
 * out to matter, a persisted field is one migration away — this is the cheaper
 * thing first, not the permanent answer.
 */
export function isPartVisible(part: Part): boolean {
  return part.features.length === 0 || part.features.some((feature) => feature.visible);
}

/**
 * Shows or hides every feature in a part.
 *
 * Locked features included: the lock protects the piece, not the view.
 */
export function setPartVisible(partId: PartId, visible: boolean): Command {
  return command({ action: visible ? 'show-part' : 'hide-part' }, (document) => {
    const part = document.project.parts.find((each) => each.id === partId);
    const ids = part?.features.map((feature) => feature.id) ?? [];
    return withFlag(document, ids, 'visible', visible);
  });
}

/**
 * Copies a part, re-pointing the derivations inside it (§3.2).
 *
 * A duplicate is a **copy with no relationship** to its original — that is
 * what separates it from a mirror (4.8), whose counterpart stays linked. So
 * every `derived` source *inside* the part is re-pointed to the copy, which is
 * what makes the copy's stitch line follow the copy's outline; a source
 * reaching into another part is left exactly where it was, because it still
 * means that other part.
 *
 * The ids are given rather than made, so the command stays a pure description
 * of an edit like every other one. One per feature, in document order; too few
 * refuses and changes nothing rather than duplicating half a part.
 *
 * The copy is placed clear of the original, because a copy drawn exactly on
 * top of its original is invisible and the first thing anyone would do is drag
 * it off, moved whole as dragging it would (`movePieces`). Given a `stepMm`
 * (step and repeat, 8.8b) it is placed that far from the original instead: the
 * maker has already shown where copies go.
 */
export function duplicatePart(
  partId: PartId,
  newPartId: PartId,
  featureIds: readonly FeatureId[],
  stepMm: Vec2 | null = null,
): Command {
  return {
    label: { action: 'duplicate-part' },
    labelFor: (document) => {
      const part = document.project.parts.find((p) => p.id === partId);
      return part === undefined
        ? { action: 'duplicate-part' }
        : { action: 'duplicate', name: part.name };
    },
    apply: (document) => {
      // A gusset is copied as long as it is: the seam it is fitted to is not
      // copied with it, and would leave the copy as it was drawn (9.1c).
      const source = withFitsKept(document.project, () => false);
      const part = source.parts.find((p) => p.id === partId);
      if (part === undefined) return document;
      if (featureIds.length < part.features.length) return document;

      const renamed = new Map<FeatureId, FeatureId>(
        part.features.map((feature, i) => [feature.id, featureIds[i]!] as const),
      );

      // Inside the part: follow the copy. Outside it: unchanged, so the copy
      // points where the original pointed and no reference is created into or
      // out of the copy.
      const into = (ref: FeatureId): FeatureId => renamed.get(ref) ?? ref;
      // Built unlocked, and locked again once it is in place. A copy of a
      // locked outline is still locked — but the lock belongs to the finished
      // copy, not to the act of making it, and leaving it on here would make
      // the placement below refuse itself and drop the copy exactly on top of
      // the original.
      const features = part.features.map((feature): Feature => ({
        ...repointed(feature, renamed.get(feature.id)!, into),
        locked: false,
      }));

      const copy: Part = { ...part, id: newPartId, name: `${part.name} copy`, features };
      const withCopy: Project = { ...document.project, parts: [...document.project.parts, copy] };

      const wasLocked = new Map<FeatureId, boolean>(
        part.features.map((feature, i) => [featureIds[i]!, feature.locked] as const),
      );

      const placed =
        stepMm === null
          ? moveClear(withCopy, [copy])
          : movePieces(withCopy, new Set([newPartId]), Vec2Ops.quantiseVec(stepMm));
      return { project: relock(placed, new Set([newPartId]), wasLocked) };
    },
  };
}

/**
 * A feature under a new id, every reference it makes passed through `into`.
 *
 * **Every** reference, not only a derivation's source: a dimension's two ends
 * and a fold mirror's fold once kept naming the original, so the copy measured
 * the original and folded about the original's crease, 230 mm off the copy
 * (Q10). The one place that knows what a feature can point at, for each way of
 * copying one.
 */
export function repointed(
  feature: Feature,
  id: FeatureId,
  into: (ref: FeatureId) => FeatureId,
): Feature {
  // A label's source is its words, so it has nothing to re-point.
  if (feature.kind === 'text-label') return { ...feature, id };

  if (feature.kind === 'measurement') {
    const { a, b } = feature.source;
    return {
      ...feature,
      id,
      source: {
        ...feature.source,
        a: { ...a, featureId: into(a.featureId) },
        b: { ...b, featureId: into(b.featureId) },
      },
    };
  }

  if (isOpened(feature)) {
    const { foldAllowance } = feature;
    const foldId = into(foldAllowance.foldId);
    return { ...feature, id, foldAllowance: { ...foldAllowance, foldId } };
  }

  if (feature.source.kind !== 'derived') return { ...feature, id };

  const op = feature.source.op;
  return {
    ...feature,
    id,
    source: {
      ...feature.source,
      sourceId: into(feature.source.sourceId),
      op:
        op.type === 'mirror' && op.axis.kind === 'fold'
          ? { ...op, axis: { ...op.axis, foldId: into(op.axis.foldId) } }
          : op,
    },
  } as Feature;
}

/** Puts the copies' locks back, once the copies have been placed. */
export function relock(
  project: Project,
  partIds: ReadonlySet<PartId>,
  wasLocked: ReadonlyMap<FeatureId, boolean>,
): Project {
  return {
    ...project,
    parts: project.parts.map((part) =>
      partIds.has(part.id)
        ? {
            ...part,
            // Only what a lock changes is rebuilt, so evaluation keeps the rest.
            features: part.features.map((feature) => {
              const locked = wasLocked.get(feature.id) ?? feature.locked;
              return locked === feature.locked ? feature : { ...feature, locked };
            }),
          }
        : part,
    ),
  };
}

/**
 * The fold, captured as the line it currently is.
 *
 * `null` when it cannot be one — a bent fold, or one that does not resolve —
 * in which case there is nothing to freeze to and the counterpart goes with
 * the fold instead.
 */
export function capturedLineOf(project: Project, foldId: FeatureId): MirrorAxis | null {
  const entry = evaluate(project)
    .parts.flatMap((part) => part.features)
    .find((e) => e.feature.id === foldId);
  if (entry?.ok !== true) return null;

  const lines = entry.path.segments.filter((segment) => segment.kind === 'line');
  const first = lines[0];
  if (first === undefined || lines.length !== entry.path.segments.length) return null;

  const angleRad = Math.atan2(first.b.y - first.a.y, first.b.x - first.a.x);
  return { kind: 'line', origin: first.a, angleRad };
}

/**
 * A counterpart frozen by **capturing the line its fold currently is**, or
 * `null` when deleting `gone` does not call for that.
 *
 * It keeps its shape, keeps following its source, and stops tracking the fold —
 * which is exactly what "freeze" has always meant, applied to the reference
 * edge instead of the derivation one.
 *
 * Not when the source goes too: nothing would be left to mirror, and the
 * counterpart is then an ordinary direct dependent, frozen as drawn geometry.
 *
 * One function for the plan and the command, so the dialog cannot offer a
 * freeze the command does not perform, or hide one it does.
 */
function withCapturedAxis(
  project: Project,
  feature: Feature,
  gone: ReadonlySet<FeatureId>,
): Feature | null {
  if (
    feature.kind === 'text-label' ||
    feature.kind === 'measurement' ||
    feature.source.kind !== 'derived'
  ) {
    return null;
  }
  const op = feature.source.op;
  if (op.type !== 'mirror' || op.axis.kind !== 'fold') return null;
  if (!gone.has(op.axis.foldId) || gone.has(feature.source.sourceId)) return null;

  const line = capturedLineOf(project, op.axis.foldId);
  if (line === null) return null;
  return { ...feature, source: { ...feature.source, op: { ...op, axis: line } } };
}

/** How far a duplicate sits from the piece it was copied from. */
const DUPLICATE_GAP_MM = 5;

/** The evaluated box of some parts' features, or `null` when they draw nothing. */
export function boxOfParts(project: Project, partIds: ReadonlySet<PartId>): Rect | null {
  return boxOfFeatures(
    project,
    new Set(
      project.parts
        .filter((part) => partIds.has(part.id))
        .flatMap((part) => part.features.map((feature) => feature.id)),
    ),
  );
}

/** The evaluated box of some features, or `null` when they draw nothing. */
export function boxOfFeatures(project: Project, ids: ReadonlySet<FeatureId>): Rect | null {
  return RectOps.unionAll(
    evaluate(project)
      .parts.flatMap((entry) => entry.features)
      .filter((entry) => ids.has(entry.feature.id))
      .flatMap((entry) => {
        const box = entry.ok ? PathOps.bbox(entry.path) : null;
        return box === null ? [] : [box];
      }),
  );
}

/**
 * Shifts freshly made copies to the right of everything already drawn.
 *
 * Measured from the whole project rather than from the original alone, so
 * duplicating the same part twice does not stack two copies in one place.
 */
export function moveClear(project: Project, copies: readonly Part[]): Project {
  const everything = boxOfParts(project, new Set(project.parts.map((part) => part.id)));
  const ids = new Set(copies.map((part) => part.id));
  const mine = boxOfParts(project, ids);
  if (everything === null || mine === null) return project;

  return movePieces(project, ids, { x: everything.maxX - mine.minX + DUPLICATE_GAP_MM, y: 0 });
}

/**
 * Moves whole pieces, as dragging them does: every feature in them, so a
 * mirror whose original moves too carries its axis along (`transformFeature`).
 * Moving only what was drawn left a mirrored slot's copy mirrored about the
 * original's line, outside its own piece.
 *
 * What a whole-piece move refuses is left where it is — only a reference out
 * of the pieces does that: a fold mirror folded about another piece's fold, or
 * a file's derivation from another piece, both of which follow what they
 * follow anyway.
 */
export function movePieces(project: Project, partIds: ReadonlySet<PartId>, deltaMm: Vec2): Project {
  return moveTogether(
    project,
    project.parts
      .filter((part) => partIds.has(part.id))
      .flatMap((part) => part.features.map((feature) => feature.id)),
    deltaMm,
  );
}

/**
 * Moves features as one, leaving where it is only what the move refuses —
 * as `movePieces` moves pieces, for features pasted into a piece (8.8b-4).
 */
export function moveTogether(
  project: Project,
  featureIds: readonly FeatureId[],
  deltaMm: Vec2,
): Project {
  const matrix = MatOps.fromTranslation(deltaMm);
  let ids = featureIds;
  // Each pass leaves out at least one feature, so this ends.
  for (;;) {
    const refused = new Set(refusedTransforms(project, ids, matrix).map((r) => r.featureId));
    if (refused.size === 0) break;
    ids = ids.filter((id) => !refused.has(id));
  }
  return transformFeatures(ids, matrix).apply({ project }).project;
}

/**
 * Which way *Mirror ↔* and *Mirror ↕* fold.
 *
 * Named for what the maker sees happen, as `FlipAxis` is: `horizontal` puts
 * the counterpart to the right, across a vertical line.
 */
export type MirrorDirection = 'horizontal' | 'vertical';

/** A captured mirror axis, as *Mirror ↔ / ↕* measure one. */
export interface Axis {
  readonly origin: Vec2;
  readonly angleRad: number;
}

/** How far a mirrored counterpart sits from its original: touching. */
const MIRROR_GAP_MM = 0;

/**
 * The line *Mirror ↔ / ↕* folds about, or `null` when there is nothing to
 * measure.
 *
 * **Defined exactly, because for an upright panel every interpretation agrees
 * and for a turned one they do not** (the design's §8):
 *
 * - **world millimetres**, the frame the rulers show and every stored
 *   coordinate uses;
 * - the bounding box is **world-axis-aligned**, not turned to the selection —
 *   "↔" means left-and-right *in the drawing*, which is what the glyph says,
 *   and a selection of two differently-turned features has no local frame to
 *   align to anyway;
 * - **horizontal** takes the vertical line through the box's maximum x;
 *   **vertical** takes the horizontal line through its minimum y. So the
 *   counterpart lands immediately right of, or below, the selection, touching.
 *
 * For a turned piece the world box is larger than the piece, so the
 * counterpart sits beside the *box*. That is accepted rather than worked
 * around: predictability is worth more than a snug fit here, and mirroring
 * across a fold line — 4.8b — is the gesture for folding along a line that is
 * not square to the world.
 *
 * The axis is computed **once** and then stored absolutely. It never tracks
 * the source: an axis that chased a bounding box would jump whenever the
 * geometry changed, moving the counterpart by twice as much for reasons
 * nobody could see.
 */
export function mirrorAxisFor(
  project: Project,
  ids: Iterable<FeatureId>,
  axis: MirrorDirection,
): Axis | null {
  const wanted = new Set(ids);
  if (wanted.size === 0) return null;

  const boxes: Rect[] = [];
  for (const part of evaluate(project).parts) {
    for (const entry of part.features) {
      if (!entry.ok || !wanted.has(entry.feature.id)) continue;
      const box = PathOps.bbox(entry.path);
      if (box !== null) boxes.push(box);
    }
  }

  const bounds = RectOps.unionAll(boxes);
  if (bounds === null) return null;

  return axis === 'horizontal'
    ? { origin: { x: bounds.maxX + MIRROR_GAP_MM, y: bounds.minY }, angleRad: Math.PI / 2 }
    : { origin: { x: bounds.minX, y: bounds.minY - MIRROR_GAP_MM }, angleRad: 0 };
}

/**
 * Why this selection cannot be mirrored, or `null`.
 *
 * Pure, and shared with the interface, so a disabled button and a refused
 * command cannot disagree (ADR 0013).
 */
export function mirrorRefusal(
  project: Project,
  ids: Iterable<FeatureId>,
  axis: MirrorDirection = 'horizontal',
): Problem | null {
  const wanted = [...new Set(ids)];

  // A label is refused outright: a mirror is a similarity, so mirrored words
  // come out rotated rather than reflected — the right way round in the wrong
  // place, which is defect D2's silent wrongness in another costume.
  const byId = new Map(
    project.parts.flatMap((part) => part.features).map((f) => [f.id, f] as const),
  );
  for (const id of wanted) {
    const feature = byId.get(id);
    if (feature?.kind === 'text-label') return problem('TEXT_WOULD_READ_BACKWARDS', {});
    // A dimension measures the drawing; a reflected copy of one would go on
    // quoting its original's number beside the counterpart. Measuring the
    // counterpart is the honest way to get the same line on the other side.
    if (feature?.kind === 'measurement') {
      return problem('DIMENSION_NOT_MIRRORED', {
        featureId: feature.id,
        featureName: feature.name,
      });
    }
  }

  return mirrorAxisFor(project, wanted, axis) === null ? problem('MIRROR_NO_AXIS', {}) : null;
}

/**
 * Counterparts that stay matched: each selected feature, reflected.
 *
 * Every counterpart mirrors **its own** original rather than being re-derived
 * from the mirrored outline. That is what makes a mirrored hole set have
 * exactly as many holes as the set it came from — redistributing along a
 * nominally-equal path can come out one short, and two panels sewn together
 * have to match (ADR 0012).
 *
 * The counterparts join **the same part**: a pair of card slots belongs to the
 * panel they are cut in. The exception is a selection holding a part's
 * **outline**: that is the piece itself being mirrored — a left made from a
 * right — and a piece of leather has one edge (S5), so every counterpart from
 * that part goes into a **new part** beside it instead, one per such part, in
 * document order. Joining the original would save a file the loader refuses.
 *
 * The ids are given rather than made, so the command stays a pure description
 * of an edit; too few feature ids, or too few part ids for the outlines
 * selected, refuses and changes nothing.
 */
export function mirrorFeatures(
  ids: readonly FeatureId[],
  newIds: readonly FeatureId[],
  axis: Axis,
  newPartIds: readonly PartId[] = [],
): Command {
  return {
    label: { action: 'mirror', count: ids.length },
    apply: (document) => {
      const wanted = [...new Set(ids)];
      if (wanted.length === 0 || newIds.length < wanted.length) return document;
      if (mirrorRefusal(document.project, wanted) !== null) return document;

      const renamed = new Map(wanted.map((id, i) => [id, newIds[i]!] as const));
      const piecesMirrored = document.project.parts.filter((part) =>
        part.features.some(
          (feature) =>
            renamed.has(feature.id) && feature.kind === 'cut-contour' && feature.role === 'outer',
        ),
      );
      if (newPartIds.length < piecesMirrored.length) return document;
      const newPartFor = new Map(piecesMirrored.map((part, i) => [part.id, newPartIds[i]!]));

      const newParts: Part[] = [];
      const parts = document.project.parts.map((part) => {
        const made = part.features.flatMap((feature) => {
          const newId = renamed.get(feature.id);
          if (
            newId === undefined ||
            feature.kind === 'text-label' ||
            feature.kind === 'measurement'
          ) {
            return [];
          }
          return [counterpartOf(feature, newId, { kind: 'line', ...axis })];
        });
        if (made.length === 0) return part;

        const newPartId = newPartFor.get(part.id);
        if (newPartId === undefined) return { ...part, features: [...part.features, ...made] };

        newParts.push({ ...part, id: newPartId, name: `${part.name} mirrored`, features: made });
        return part;
      });

      return { project: { ...document.project, parts: [...parts, ...newParts] } };
    },
  };
}

/**
 * Why this selection cannot be folded about this fold, or `null`.
 *
 * Pure and shared with the interface, so a disabled button carries the same
 * reason the command would give (ADR 0013).
 */
export function foldMirrorRefusal(
  project: Project,
  ids: Iterable<FeatureId>,
  foldId: FeatureId,
): Problem | null {
  const wanted = [...new Set(ids)];
  const byId = new Map(
    project.parts.flatMap((part) => part.features).map((f) => [f.id, f] as const),
  );

  const fold = byId.get(foldId);
  if (fold === undefined || fold.kind !== 'fold-line') {
    return problem('MIRROR_FOLD_MISSING', {
      featureId: foldId,
      featureName: fold?.name ?? 'That feature',
      foldId,
    });
  }

  for (const id of wanted) {
    const feature = byId.get(id);
    if (feature === undefined) continue;

    // The fold is the axis, not something to mirror about itself.
    if (feature.id === foldId) return problem('MIRROR_NO_AXIS', {});

    // S5, said **before** the gesture rather than after it. A piece of leather
    // has one edge, and completing a contour from half of one needs a boolean
    // union this project does not have and deliberately has not bought
    // (ADR 0008). The message names both real alternatives.
    if (feature.kind === 'cut-contour' && feature.role === 'outer') {
      const part = project.parts.find((candidate) =>
        candidate.features.some((f) => f.id === feature.id),
      );
      return problem('MIRROR_OUTLINE_ACROSS_FOLD', {
        featureId: feature.id,
        featureName: feature.name,
        partName: part?.name ?? 'This part',
      });
    }
  }

  return mirrorRefusal(project, wanted);
}

/**
 * Counterparts folded about a fold line — symmetry a maker keeps working with.
 *
 * The difference from `mirrorFeatures` is the whole slice. That one captures a
 * line and freezes it, so widening the piece afterwards leaves the counterpart
 * behind. This one **references the fold**, so moving the fold re-mirrors
 * everything folded about it: a wallet's card slots stay the mirror of each
 * other while its width is still being decided.
 *
 * The counterparts join the **same part**, because a fold is inside one piece
 * of leather. Two separate pieces — a left and a right — are `mirrorFeatures`
 * with a captured axis instead.
 *
 * The fold is **named, never inferred**: no nearest-fold heuristic, because a
 * mirror about the wrong line is not visibly wrong until the leather is cut.
 */
export function mirrorAcrossFold(
  ids: readonly FeatureId[],
  newIds: readonly FeatureId[],
  foldId: FeatureId,
): Command {
  return {
    label: { action: 'mirror-across-fold', count: ids.length },
    apply: (document) => {
      const wanted = [...new Set(ids)];
      if (wanted.length === 0 || newIds.length < wanted.length) return document;
      if (foldMirrorRefusal(document.project, wanted, foldId) !== null) return document;

      const renamed = new Map(wanted.map((id, i) => [id, newIds[i]!] as const));

      return {
        project: {
          ...document.project,
          parts: document.project.parts.map((part) => {
            const made = part.features.flatMap((feature) => {
              const newId = renamed.get(feature.id);
              if (
                newId === undefined ||
                feature.kind === 'text-label' ||
                feature.kind === 'measurement'
              ) {
                return [];
              }
              return [counterpartOf(feature, newId, { kind: 'fold', foldId })];
            });
            return made.length === 0 ? part : { ...part, features: [...part.features, ...made] };
          }),
        },
      };
    },
  };
}

/**
 * The same feature, mirror-derived from itself: same kind, same role.
 *
 * A label is excluded by the type, not by a check: its source is its words, so
 * it has nowhere to put a derivation, and `mirrorRefusal` has already turned
 * one away before this is reached.
 */
function counterpartOf(
  feature: Exclude<Feature, { kind: 'text-label' | 'measurement' }>,
  id: FeatureId,
  axis: MirrorAxis,
): Feature {
  const source = {
    kind: 'derived' as const,
    sourceId: feature.id,
    op: { type: 'mirror' as const, axis, glideMm: 0 },
  };

  return {
    // Its original's fold allowance comes through the geometry it mirrors, and
    // must not be added a second time (9.1b).
    // Its hardware is its original's, and read there (9.3a).
    ...withoutHardware(isOpened(feature) ? asDrawn(feature) : feature),
    id,
    name: `${feature.name}${MIRRORED}`,
    // A counterpart's own, not its original's: it starts visible and free
    // whatever the original happens to be.
    visible: true,
    locked: false,
    source,
  } as Feature;
}

/**
 * Makes a derived feature follow a different source, keeping its parameters.
 *
 * How an outline is replaced without losing the stitching that followed it. A
 * hole kept from an edge stays where it is instead, and its distances are what
 * they are from the new one (9.24b): the same numbers would move it.
 * Changes nothing where `setSourceRefusal` says why.
 */
export function setSource(id: FeatureId, sourceId: FeatureId): Command {
  return {
    label: { action: 'follow-another' },
    labelFor: (document) => {
      const source = document.project.parts
        .flatMap((p) => p.features)
        .find((f) => f.id === sourceId);
      return source === undefined
        ? { action: 'follow-another' }
        : { action: 'follow', name: source.name };
    },
    apply: (document) => {
      if (setSourceRefusal(document.project, id, sourceId) !== null) return document;
      const project = mapFeature(document.project, id, (feature) => {
        if (isFromEdge(feature)) {
          const placed = followingAnother(document.project, feature, sourceId);
          return 'hole' in placed ? placed.hole : feature;
        }
        return feature.kind !== 'text-label' &&
          feature.kind !== 'measurement' &&
          feature.source.kind === 'derived'
          ? { ...feature, source: { ...feature.source, sourceId } }
          : feature;
      });
      // A hole mirroring another one is now for what that one is for.
      return { project: withHardwareNames(document.project, project) };
    },
  };
}

/**
 * Why `setSource` changes nothing, or null: what the graph would not allow, or
 * an outline with no straight edge for a hole to be kept from. *Follows* offers
 * what this does not refuse.
 */
export function setSourceRefusal(
  project: Project,
  id: FeatureId,
  sourceId: FeatureId,
): Problem | null {
  const refused = followRefusal(project, id, sourceId);
  if (refused !== null) return refused;
  const feature = findFeature(project, id)?.feature;
  if (feature === undefined || !isFromEdge(feature)) return null;
  const placed = followingAnother(project, feature, sourceId);
  return 'problem' in placed ? placed.problem : null;
}

interface DeleteOutcome {
  /**
   * What it is done to: the project, with the outlines that lose their fold
   * settled, and what names a corner of a frozen outline renumbered.
   */
  readonly project: Project;
  /** Outlines kept as long as their deleted fold's allowance made them. */
  readonly allowancesKept: number;
  /** Every feature that goes, requested or not. */
  readonly gone: ReadonlySet<FeatureId>;
  /** Features kept as drawn geometry, by id. */
  readonly frozen: ReadonlyMap<FeatureId, Feature>;
  readonly requestedCount: number;
}

/**
 * What a delete actually does, or null when it must be refused.
 *
 * Shared by the command and its undo label, so the menu cannot describe a
 * different delete from the one that happened.
 */
function resolveDelete(
  project: Project,
  ids: readonly FeatureId[],
  resolution: DeleteResolution | undefined,
): DeleteOutcome | null {
  if (deleteRefusal(project, ids) !== null) return null;
  const plan = planDelete(project, ids);

  const gone = new Set(plan.requested);
  const frozen = new Map<FeatureId, Feature>();

  const requestedCount = plan.requested.length;
  if (takesNothingElse(plan)) return { project, gone, frozen, requestedCount, allowancesKept: 0 };
  if (resolution === undefined) return null;

  if (resolution === 'delete-dependents') {
    for (const dependent of plan.dependents) gone.add(dependent.featureId);
    const without = settled(project, new Set(ids), 'remove');
    return { project: without, gone, frozen, requestedCount, allowancesKept: 0 };
  }

  const kept = settled(project, new Set(ids), 'keep');
  const resolved = new Map(
    evaluate(kept)
      .parts.flatMap((part) => part.features)
      .map((entry) => [entry.feature.id, entry] as const),
  );
  return {
    ...keepDependents(kept, plan.requested, plan.dependents, resolved),
    requestedCount,
    allowancesKept: plan.allowances.filter((a) => a.freezable).length,
  };
}

/**
 * *Keep what can be kept*: what goes and what is frozen, and the project with
 * what names a corner of the frozen naming it still. One function for the plan
 * and the command, so the dialog cannot say a feature stays that goes.
 */
function keepDependents(
  project: Project,
  requested: readonly FeatureId[],
  dependents: readonly Omit<PlannedDependent, 'staysIfKept'>[],
  resolved: ReadonlyMap<FeatureId, ResolvedFeature>,
): Pick<DeleteOutcome, 'project' | 'gone' | 'frozen'> {
  const gone = new Set(requested);
  const frozen = new Map<FeatureId, Feature>();
  const byId = new Map(
    project.parts.flatMap((part) => part.features).map((f) => [f.id, f] as const),
  );

  // A counterpart folded about a deleted fold is frozen by capturing the fold's
  // line, not by turning it into drawn geometry — see `withCapturedAxis`.
  const capturedAxes = new Map<FeatureId, Feature>();
  for (const feature of project.parts.flatMap((part) => part.features)) {
    const captured = withCapturedAxis(project, feature, gone);
    if (captured !== null) capturedAxes.set(feature.id, captured);
  }

  for (const dependent of dependents) {
    // Asked **before** `direct`, which only knows the *derives* edge: a
    // counterpart depends on its fold through the **references** edge, so it
    // is a direct dependent of the fold without its `sourceId` saying so.
    //
    // What was deleted is its axis, not its source, so it keeps mirroring —
    // about the line the fold was on. Better than flattening it to a path,
    // because it still follows the piece it mirrors.
    const captured = capturedAxes.get(dependent.featureId);
    if (captured !== undefined) {
      frozen.set(dependent.featureId, captured);
      continue;
    }

    if (!dependent.direct) continue;
    const feature = byId.get(dependent.featureId)!;
    const entry = resolved.get(dependent.featureId);
    if (
      dependent.freezable &&
      entry?.ok === true &&
      isFreezable(feature) &&
      feature.source.kind === 'derived'
    ) {
      const followed = byId.get(feature.source.sourceId);
      const from = followed?.name ?? 'a deleted feature';
      frozen.set(feature.id, frozenAs(project, feature, entry.path, from));
    } else {
      gone.add(dependent.featureId);
    }
  }

  // Whatever still follows something that is going — and not through a frozen
  // feature, which no longer follows anything — goes with it.
  const afterFreeze = applyOutcome(project, { gone: new Set(), frozen });
  const shown = withCornersShown(afterFreeze, frozen.keys(), (id) => resolved.get(id));
  for (const id of dependentsOf(shown.project, gone)) gone.add(id);

  for (const [id, feature] of shown.frozen) if (!gone.has(id)) frozen.set(id, feature);
  return { project: shown.project, gone, frozen };
}

/** Removes and freezes features, leaving untouched parts identical by reference. */
function applyOutcome(project: Project, outcome: Pick<DeleteOutcome, 'gone' | 'frozen'>): Project {
  const removed = new Set(seamsDependingOn(project, outcome.gone));
  return {
    ...project,
    ...(removed.size === 0
      ? {}
      : { seams: (project.seams ?? []).filter((seam) => !removed.has(seam)) }),
    parts: project.parts.map((part) =>
      part.features.some((f) => outcome.gone.has(f.id) || outcome.frozen.has(f.id))
        ? {
            ...part,
            features: part.features
              .filter((f) => !outcome.gone.has(f.id))
              .map((f) => outcome.frozen.get(f.id) ?? f),
          }
        : part,
    ),
  };
}

function deleteLabel(
  project: Project,
  ids: readonly FeatureId[],
  resolution: DeleteResolution | undefined,
  partName?: string,
): HistoryLabel {
  const names = project.parts.flatMap((p) => p.features).filter((f) => ids.includes(f.id));
  // Named when it is one thing — the part, or its one feature — and counted otherwise.
  const name = partName ?? (names.length === 1 ? names[0]!.name : undefined);
  const what = name === undefined ? { count: names.length } : { name };

  const outcome = resolveDelete(project, ids, resolution);
  if (outcome === null) return { action: 'delete', ...what };
  const sewn = applyOutcome(outcome.project, outcome).seams ?? [];
  return {
    action: 'delete',
    ...what,
    dependents:
      outcome.gone.size - outcome.requestedCount + (project.seams ?? []).length - sewn.length,
    frozen: outcome.frozen.size + outcome.allowancesKept,
  };
}

/** Whether anything upstream of `feature` is among the features being moved. */
function movesWithItsSource(
  byId: ReadonlyMap<FeatureId, Feature>,
  feature: Feature,
  targets: ReadonlySet<FeatureId>,
): boolean {
  const seen = new Set<FeatureId>();
  let at: Feature | undefined = feature;
  while (at !== undefined && at.source.kind === 'derived' && !seen.has(at.id)) {
    seen.add(at.id);
    if (targets.has(at.source.sourceId)) return true;
    at = byId.get(at.source.sourceId);
  }
  return false;
}

/** The feature at the top of a derivation chain: the one that owns geometry. */
function rootOf(byId: ReadonlyMap<FeatureId, Feature>, feature: Feature): Feature {
  const seen = new Set<FeatureId>();
  let at = feature;
  while (at.source.kind === 'derived' && !seen.has(at.id)) {
    seen.add(at.id);
    const next = byId.get(at.source.sourceId);
    if (next === undefined) return at;
    at = next;
  }
  return at;
}
