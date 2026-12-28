import { approxEq, EPS_ANGLE, quantise, type Mm } from '@leathercad/core';
import {
  evaluate,
  isHolesAlongALine,
  referencesOf,
  withOwnHardware,
  type Feature,
  type FeatureId,
  type MirrorAxis,
  type Part,
  type PartId,
  type Project,
  type ResolvedFeature,
  type Seam,
  type SeamId,
  type SeamSide,
} from '@leathercad/domain';
import { Vec2Ops, type Path, type Vec2 } from '@leathercad/geometry';

import {
  boxOfFeatures,
  boxOfParts,
  capturedLineOf,
  cutOut,
  drawnStitchLine,
  foldLine,
  markingLine,
  moveClear,
  movePieces,
  moveTogether,
  pathPart,
  relock,
  repointed,
} from './commands.js';
import { command, type Command } from './document.js';
import { frozenAs, isFreezable, withCornersShown } from './frozen.js';
import { withFitsKept } from './gussetFit.js';

/**
 * Whole pieces lifted out of a project (8.8b): their parts as stored, and the
 * seams sewn between them. Nothing they draw points outside them, so they paste
 * into any project — the one they came from, or another tab's. A fold may still
 * name a piece left behind (`renested`).
 */
export interface CopiedPieces {
  readonly parts: readonly Part[];
  readonly seams: readonly Seam[];
}

/** A feature a copy could not take as it was, by name: what the maker is told. */
export interface CopyLoss {
  readonly featureName: string;
  readonly partName: string;
}

/** A seam a copy could not take, by the pieces it sews: what the maker is told. */
export interface SeamLoss {
  readonly aPartName: string;
  readonly bPartName: string;
}

export interface PiecesCopy {
  readonly pieces: CopiedPieces;
  /** Follows a piece left behind, so copied as the geometry it draws now. */
  readonly frozen: readonly CopyLoss[];
  /** Points at a piece left behind and has no drawn form to keep: left out. */
  readonly dropped: readonly CopyLoss[];
  /** Sewn to a corner the copy does not show, though the holes of both sides came: left out. */
  readonly unsewn: readonly SeamLoss[];
}

/** Fresh ids for a paste, in the copy's order: its parts, its features, its seams. */
export interface PasteIds {
  readonly parts: readonly PartId[];
  readonly features: readonly FeatureId[];
  readonly seams: readonly SeamId[];
}

/**
 * Copies whole pieces, resolving every reference that leaves them — so a copy
 * never dangles, wherever it is pasted.
 *
 * A reference out of the pieces is resolved the way deleting what it points at
 * would resolve it (`freeze`), because the paste will not have it either:
 *
 * - a feature that **follows** a piece left behind — a mirrored piece's
 *   outline and stitch line, without the piece they mirror — is kept as the
 *   geometry it draws now, and says what it was frozen from;
 * - a mirrored **hole set** has no drawn form to freeze to, so it follows the
 *   copy's own stitch line instead, made as its original's holes were made
 *   along the original's: the same holes, since a mirror moves a line and its
 *   holes alike;
 * - a **dimension** to a piece left behind measures nothing, and goes.
 *
 * Seams go with the pieces when both their hole sets do, and a gusset fitted to
 * one goes on being. One sewn to a corner the copy does not show is left out and
 * named (`withCornersShown`). A gusset copied without its seam, for that or for
 * its panel being left behind, keeps the length it has. Pure: read from the
 * project, which is not changed.
 */
export function copyPieces(source: Project, partIds: Iterable<PartId>): PiecesCopy {
  const wanted = new Set(partIds);
  const taken = (from: Project): Part[] => from.parts.filter((part) => wanted.has(part.id));

  // A gusset is copied as long as it is where its seam does not come, or it
  // would go back to how it was drawn. Which seams come is known only once the
  // copy is made: one goes with a corner the copy does not show, too.
  let project = source;
  let made = resolveOut(project, allFeatures(taken(project)));
  for (;;) {
    const sewn = new Set(made.seams.map((seam) => seam.id));
    const lengthsKept = withFitsKept(project, (seam) => sewn.has(seam.id));
    if (lengthsKept === project) break;
    project = lengthsKept;
    made = resolveOut(project, allFeatures(taken(project)));
  }

  const { kept, seams, ...losses } = made;
  return {
    pieces: {
      parts: taken(project).map((part) => ({
        ...part,
        features: part.features.flatMap((f) => kept.get(f.id) ?? []),
      })),
      seams,
    },
    ...losses,
  };
}

/** Features lifted out of their pieces (8.8b-4), for a paste into a piece. */
export interface CopiedFeatures {
  readonly features: readonly Feature[];
  /** Seams between two hole sets both copied. */
  readonly seams: readonly Seam[];
}

export interface FeaturesCopy {
  readonly copied: CopiedFeatures;
  readonly frozen: readonly CopyLoss[];
  readonly dropped: readonly CopyLoss[];
  readonly unsewn: readonly SeamLoss[];
}

/**
 * Copies features, in document order, resolving every reference that leaves
 * them as `copyPieces` does (8.8b-4): a derived feature comes with its source
 * when the source comes too, and is frozen to what it draws now when it does
 * not. The one thing a piece's copy never meets: a fold mirror copied with its
 * original but not its fold keeps mirroring it, about the line the fold is on
 * — as deleting the fold would keep it (`withCapturedAxis`). Pure.
 */
export function copyFeatures(project: Project, featureIds: Iterable<FeatureId>): FeaturesCopy {
  const wanted = new Set(featureIds);
  const features = allFeatures(project.parts).filter((f) => wanted.has(f.id));
  const { kept, seams, ...losses } = resolveOut(project, features);
  return {
    copied: {
      features: features.flatMap((f) => {
        const copy = kept.get(f.id);
        return copy === undefined ? [] : [copy];
      }),
      seams,
    },
    ...losses,
  };
}

/**
 * The features of a copy, each as it will be pasted: what points out of them
 * resolved — re-rooted, its axis captured, frozen, or dropped and named — and
 * the seams sewn between them.
 */
function resolveOut(
  project: Project,
  features: readonly Feature[],
): {
  kept: ReadonlyMap<FeatureId, Feature>;
  seams: readonly Seam[];
  frozen: CopyLoss[];
  dropped: CopyLoss[];
  unsewn: SeamLoss[];
} {
  const original = new Map(allFeatures(project.parts).map((f) => [f.id, f] as const));
  const partNameOf = new Map(
    project.parts.flatMap((part) => part.features.map((f) => [f.id, part.name] as const)),
  );
  const kept = new Map(features.map((f) => [f.id, f] as const));

  let resolved: ReadonlyMap<FeatureId, ResolvedFeature> | null = null;
  const evaluated = (id: FeatureId): ResolvedFeature | undefined => {
    resolved ??= new Map(
      evaluate(project)
        .parts.flatMap((part) => part.features)
        .map((entry) => [entry.feature.id, entry] as const),
    );
    return resolved.get(id);
  };

  const frozen: CopyLoss[] = [];
  const drawn = new Set<FeatureId>();
  const dropped: CopyLoss[] = [];
  const loss = (feature: Feature): CopyLoss => ({
    featureName: feature.name,
    partName: partNameOf.get(feature.id) ?? '',
  });

  // Until nothing points out: a feature re-rooted onto one that is later
  // dropped is resolved again, and each feature can change only so often.
  let changed = true;
  while (changed) {
    changed = false;
    for (const feature of kept.values()) {
      if (referencesOf(feature).every((ref) => kept.has(ref))) continue;
      changed = true;

      const rerooted =
        rerootedMirror(withOwnHardware(project, feature), original, kept) ??
        capturedAxis(project, feature, kept);
      if (rerooted !== null) {
        kept.set(feature.id, rerooted);
        continue;
      }
      const entry = evaluated(feature.id);
      if (isFreezable(feature) && feature.source.kind === 'derived' && entry?.ok === true) {
        const from = original.get(feature.source.sourceId)?.name ?? feature.name;
        kept.set(feature.id, frozenAs(project, feature, entry.path, from));
        drawn.add(feature.id);
        frozen.push(loss(feature));
        continue;
      }
      kept.delete(feature.id);
      dropped.push(loss(feature));
    }
  }

  // What names a corner of an outline that is now drawn names it still: worked
  // out on the project with only the copy left in it.
  const within = seamsWithin(project, kept);
  const copy: Project = {
    ...project,
    parts: project.parts.map((part) => ({
      ...part,
      features: part.features.flatMap((f) => kept.get(f.id) ?? []),
    })),
    seams: within,
  };
  const shown = withCornersShown(copy, drawn, evaluated);
  for (const id of shown.frozen.keys()) frozen.push(loss(original.get(id)!));
  const seams = shown.project.seams ?? [];
  const sewn = new Set(seams.map((seam) => seam.id));
  const pieceOf = ({ holeSetId }: SeamSide): string => partNameOf.get(holeSetId) ?? '';
  return {
    kept: new Map(allFeatures(shown.project.parts).map((f) => [f.id, f] as const)),
    seams,
    frozen,
    dropped,
    unsewn: within
      .filter((seam) => !sewn.has(seam.id))
      .map(({ a, b }) => ({ aPartName: pieceOf(a), bPartName: pieceOf(b) })),
  };
}

/**
 * A pasted fold, folding with the pasted copy of its other piece (9.1a). One
 * whose other piece did not come goes on naming it: a copy wraps what its
 * original wrapped, and in a project without that piece the fold says so.
 */
function renested(feature: Feature, pieceIds: ReadonlyMap<PartId, PartId>): Feature {
  if (feature.kind !== 'fold-line' || feature.nesting === undefined) return feature;
  const otherPartId = pieceIds.get(feature.nesting.otherPartId);
  if (otherPartId === undefined) return feature;
  return { ...feature, nesting: { ...feature.nesting, otherPartId } };
}

/**
 * A fold pasted into `partId`, saying nothing of its other piece when that is
 * the one it is now on (9.1a): a piece does not fold round itself, as
 * `setFoldNesting` refuses to say.
 */
function unnestedFrom(feature: Feature, partId: PartId): Feature {
  if (feature.kind !== 'fold-line' || feature.nesting?.otherPartId !== partId) return feature;
  const { nesting: _own, ...rest } = feature;
  return rest;
}

/** The seams whose two hole sets are both in a copy. */
function seamsWithin(project: Project, kept: ReadonlyMap<FeatureId, Feature>): Seam[] {
  return (project.seams ?? []).filter(
    (seam) => kept.has(seam.a.holeSetId) && kept.has(seam.b.holeSetId),
  );
}

/**
 * A fold mirror whose original comes but whose fold does not, mirroring about
 * the line the fold is on now; `null` for anything else, or a fold that is no
 * straight line to capture.
 */
function capturedAxis(
  project: Project,
  feature: Feature,
  kept: ReadonlyMap<FeatureId, Feature>,
): Feature | null {
  if (feature.source.kind !== 'derived' || feature.source.op.type !== 'mirror') return null;
  const op = feature.source.op;
  if (op.axis.kind !== 'fold' || kept.has(op.axis.foldId)) return null;
  if (!kept.has(feature.source.sourceId)) return null;
  const line = capturedLineOf(project, op.axis.foldId);
  if (line === null) return null;
  return { ...feature, source: { ...feature.source, op: { ...op, axis: line } } } as Feature;
}

/**
 * Pastes copied pieces with fresh ids, every reference among them re-pointed
 * to the pasted copies (8.8b).
 *
 * Centred on `at` when the maker pasted at a point on the board — moved by a
 * whole number of quanta, so a typed position stays typed — and otherwise
 * clear of everything, as *Duplicate* places a copy. Names, quantities, locks
 * and hidden features come as they were. One step of undo.
 *
 * The ids are given rather than made, so the command stays a pure description
 * of an edit; too few, or a copy of no pieces, refuses and changes nothing. A
 * copy that draws nothing has no centre, and lands where it was. A point that
 * is not finite is refused at once, with a `RangeError` naming it.
 */
export function pastePieces(
  pieces: CopiedPieces,
  ids: PasteIds,
  at: Vec2 | null,
  stepMm: Vec2 | null = null,
): Command {
  if (at !== null) Vec2Ops.assertFiniteVec(at, 'paste point');
  if (stepMm !== null) Vec2Ops.assertFiniteVec(stepMm, 'paste step');
  return command({ action: 'paste', count: pieces.parts.length }, (document) => {
    const features = allFeatures(pieces.parts);
    if (
      pieces.parts.length === 0 ||
      ids.parts.length < pieces.parts.length ||
      ids.features.length < features.length ||
      ids.seams.length < pieces.seams.length
    ) {
      return document;
    }

    const renamed = new Map(features.map((f, i) => [f.id, ids.features[i]!] as const));
    const into = (ref: FeatureId): FeatureId => renamed.get(ref) ?? ref;
    const pieceIds = new Map(pieces.parts.map((part, i) => [part.id, ids.parts[i]!] as const));
    const wasLocked = new Map(features.map((f) => [renamed.get(f.id)!, f.locked] as const));

    // Unlocked until placed, as a duplicate is: a lock is the finished
    // piece's, and would refuse the move that places it.
    const pasted = pieces.parts.map((part, i): Part => ({
      ...part,
      id: ids.parts[i]!,
      features: part.features.map((f) => ({
        ...renested(repointed(f, renamed.get(f.id)!, into), pieceIds),
        locked: false,
      })),
    }));
    const seams = pieces.seams.map((seam, i): Seam => ({
      ...seam,
      id: ids.seams[i]!,
      a: { ...seam.a, holeSetId: into(seam.a.holeSetId) },
      b: { ...seam.b, holeSetId: into(seam.b.holeSetId) },
    }));

    const project: Project = {
      ...document.project,
      parts: [...document.project.parts, ...pasted],
      ...(seams.length === 0 ? {} : { seams: [...(document.project.seams ?? []), ...seams] }),
    };
    const partIds = new Set(pasted.map((part) => part.id));
    return { project: relock(placed(project, pasted, partIds, at, stepMm), partIds, wasLocked) };
  });
}

/**
 * Pastes copied features into the piece `partId` with fresh ids, every
 * reference among them re-pointed to the pasted copies (8.8b-4).
 *
 * Centred on `at` when pasted at a point, moved by whole quanta; `stepMm` away
 * from where they were copied, for step and repeat; otherwise where they were
 * copied from — a duplicate inside its own piece stands on its original until
 * it is moved, so the move is the step. Locks come as they were. One step of
 * undo.
 *
 * Refuses, changing nothing: no such piece, too few ids, nothing to paste, or
 * an outline among the features — a piece has one (S5), and a copy of
 * features never holds one, since an outline stands for its piece.
 */
export function pasteFeatures(
  copied: CopiedFeatures,
  ids: Omit<PasteIds, 'parts'>,
  partId: PartId,
  at: Vec2 | null,
  stepMm: Vec2 | null = null,
): Command {
  if (at !== null) Vec2Ops.assertFiniteVec(at, 'paste point');
  if (stepMm !== null) Vec2Ops.assertFiniteVec(stepMm, 'paste step');
  return command({ action: 'paste-features', count: copied.features.length }, (document) => {
    const { features, seams } = copied;
    const target = document.project.parts.find((part) => part.id === partId);
    if (
      target === undefined ||
      features.length === 0 ||
      ids.features.length < features.length ||
      ids.seams.length < seams.length ||
      features.some((f) => f.kind === 'cut-contour' && f.role === 'outer')
    ) {
      return document;
    }

    const renamed = new Map(features.map((f, i) => [f.id, ids.features[i]!] as const));
    const into = (ref: FeatureId): FeatureId => renamed.get(ref) ?? ref;
    const wasLocked = new Map(features.map((f) => [renamed.get(f.id)!, f.locked] as const));
    const pasted = features.map((f) => ({
      ...unnestedFrom(repointed(f, renamed.get(f.id)!, into), partId),
      locked: false,
    }));

    const project: Project = {
      ...document.project,
      parts: document.project.parts.map((part) =>
        part === target ? { ...part, features: [...part.features, ...pasted] } : part,
      ),
      ...(seams.length === 0
        ? {}
        : {
            seams: [
              ...(document.project.seams ?? []),
              // On one piece now, so neither side is a gusset to the other (9.1c).
              ...seams.map(({ gusset: _, ...seam }, i): Seam => ({
                ...seam,
                id: ids.seams[i]!,
                a: { ...seam.a, holeSetId: into(seam.a.holeSetId) },
                b: { ...seam.b, holeSetId: into(seam.b.holeSetId) },
              })),
            ],
          }),
    };
    const pastedIds = pasted.map((f) => f.id);
    const offset = offsetFor(project, new Set(pastedIds), at, stepMm);
    const placed =
      approxEq(offset.x, 0) && approxEq(offset.y, 0)
        ? project
        : moveTogether(project, pastedIds, offset);
    return { project: relock(placed, new Set([partId]), wasLocked) };
  });
}

/** How far a paste of features moves them from where they were copied. */
function offsetFor(
  project: Project,
  ids: ReadonlySet<FeatureId>,
  at: Vec2 | null,
  stepMm: Vec2 | null,
): Vec2 {
  if (stepMm !== null) return Vec2Ops.quantiseVec(stepMm);
  const box = at === null ? null : boxOfFeatures(project, ids);
  if (at === null || box === null) return { x: 0, y: 0 };
  return {
    x: quantise(at.x - (box.minX + box.maxX) / 2),
    y: quantise(at.y - (box.minY + box.maxY) / 2),
  };
}

function placed(
  project: Project,
  pasted: readonly Part[],
  partIds: ReadonlySet<PartId>,
  at: Vec2 | null,
  stepMm: Vec2 | null,
): Project {
  if (stepMm !== null) return movePieces(project, partIds, Vec2Ops.quantiseVec(stepMm));
  if (at === null) return moveClear(project, pasted);
  const box = boxOfParts(project, partIds);
  if (box === null) return project;
  const centre = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
  return movePieces(project, partIds, {
    x: quantise(at.x - centre.x),
    y: quantise(at.y - centre.y),
  });
}

/**
 * How far `partIds` were moved between two projects, or `null` when what
 * happened was anything but that (step and repeat, 8.8b): the pieces not
 * moved whole, by one offset, or any other piece touched. Quantised, as a move
 * is, and `null` for no move at all.
 *
 * Read from the result rather than from the command, so a drag, *Move by* and
 * a nudge are all the same to it.
 */
export function pieceStep(
  before: Project,
  after: Project,
  partIds: ReadonlySet<PartId>,
): Vec2 | null {
  return featureStep(
    before,
    after,
    new Set(
      before.parts
        .filter((part) => partIds.has(part.id))
        .flatMap((part) => part.features.map((f) => f.id)),
    ),
  );
}

/**
 * `pieceStep` for features (8.8b-4): how far `featureIds` were moved as one,
 * or `null` when anything else happened — another feature touched, one added
 * or taken away, or those moved apart.
 */
export function featureStep(
  before: Project,
  after: Project,
  featureIds: ReadonlySet<FeatureId>,
): Vec2 | null {
  // Read off what is drawn for itself, which a move carries rigidly: what
  // follows it may not — a mirror about a fold slid along its own line stays.
  const measured = rootsAmong(before, featureIds);
  const was = boxOfFeatures(before, measured);
  const is = boxOfFeatures(after, measured);
  if (was === null || is === null || before.parts.length !== after.parts.length) return null;

  const step = Vec2Ops.quantiseVec({ x: is.minX - was.minX, y: is.minY - was.minY });
  if (approxEq(step.x, 0) && approxEq(step.y, 0)) return null;

  // Moved as one means exactly what moving them as one makes of them.
  const expected = moveTogether(before, [...featureIds], step).parts;
  const same = after.parts.every((part, i) => {
    const old = expected[i];
    return (
      old?.id === part.id &&
      old.features.length === part.features.length &&
      old.features.every((feature, k) =>
        featureIds.has(feature.id)
          ? JSON.stringify(feature) === JSON.stringify(part.features[k])
          : feature === part.features[k],
      )
    );
  });
  return same ? step : null;
}

/** The features among `ids` that follow nothing; all of them when none does. */
function rootsAmong(project: Project, ids: ReadonlySet<FeatureId>): ReadonlySet<FeatureId> {
  const roots = allFeatures(project.parts).filter(
    (f) => ids.has(f.id) && f.source.kind !== 'derived' && f.source.kind !== 'measurement',
  );
  return roots.length === 0 ? ids : new Set(roots.map((f) => f.id));
}

/**
 * A mirror of a feature left behind, re-derived inside the copy, or `null`.
 *
 * Holes along a line (`Y`) placed along a line `Z`: when the copy holds the
 * mirror of `Z` about the same axis, the mirror of `Y` is the same holes placed
 * along the mirror of `Z` — placing holes commutes with a reflection, tangents
 * and order included.
 */
function rerootedMirror(
  feature: Feature,
  original: ReadonlyMap<FeatureId, Feature>,
  kept: ReadonlyMap<FeatureId, Feature>,
): Feature | null {
  // Only holes along a line, which have no drawn form to freeze to. An offset
  // does not commute with a reflection exactly: the offset of a mirrored
  // outline is the mirror of the stitch line, run the other way round — which
  // turns its holes about and moves where a seam starts.
  if (!isHolesAlongALine(feature.kind)) return null;
  if (feature.source.kind !== 'derived' || feature.source.op.type !== 'mirror') return null;
  if (kept.has(feature.source.sourceId)) return null;
  const axis = feature.source.op.axis;
  const glideMm = feature.source.op.glideMm;
  if (axis.kind === 'fold' && !kept.has(axis.foldId)) return null;

  const mirrored = original.get(feature.source.sourceId);
  if (mirrored?.source.kind !== 'derived' || mirrored.source.op.type === 'mirror') return null;
  const from = mirrored.source.sourceId;

  // Matched as the copy was made, not as it stands: the mirror of `Z` may be
  // frozen already, and is still exactly where its holes belong.
  for (const id of kept.keys()) {
    const candidate = original.get(id);
    const source = candidate?.source;
    if (
      candidate !== undefined &&
      source !== undefined &&
      source.kind === 'derived' &&
      source.sourceId === from &&
      source.op.type === 'mirror' &&
      approxEq(source.op.glideMm, glideMm) &&
      sameAxis(source.op.axis, axis)
    ) {
      return { ...feature, source: { ...mirrored.source, sourceId: candidate.id } } as Feature;
    }
  }
  return null;
}

function sameAxis(a: MirrorAxis, b: MirrorAxis): boolean {
  if (a.kind === 'fold') return b.kind === 'fold' && a.foldId === b.foldId;
  return (
    b.kind === 'line' &&
    Vec2Ops.equals(a.origin, b.origin) &&
    approxEq(a.angleRad, b.angleRad, EPS_ANGLE)
  );
}

function allFeatures(parts: readonly Part[]): Feature[] {
  return parts.flatMap((part) => part.features);
}

/** A piece as drawn elsewhere — an imported file's (9.20) — its paths sorted by role. */
export interface DrawnPiece {
  readonly name: string;
  readonly outline: Path;
  readonly cutOuts: readonly Path[];
  readonly stitchLines: readonly Path[];
  readonly foldLines: readonly Path[];
  readonly markings: readonly Path[];
}

/**
 * Drawn pieces made parts, as one undo step (9.20): each outline a part, with
 * its cut-outs, its stitch lines drawn as they were, its folds (valley, as the
 * fold tool makes them) and its markings (alignment, as an open drawn line
 * is), of the maker's leather when its thickness is given. Every feature is drawn geometry, so
 * the parts are sound by construction: one outer contour each, every inner
 * one closed. Into an empty project they keep their place; into one with a
 * drawing they land clear of it, as a paste does.
 */
export function importPieces(
  pieces: readonly DrawnPiece[],
  nextId: () => string,
  leatherThicknessMm?: Mm,
): { command: Command; partIds: readonly PartId[] } {
  const parts = pieces.map((piece): Part => {
    const outline = pathPart(nextId() as PartId, nextId() as FeatureId, piece.name, piece.outline);
    const drawn = (path: Path) => ({ kind: 'path', path }) as const;
    const id = () => nextId() as FeatureId;
    return {
      ...outline,
      ...(leatherThicknessMm === undefined ? {} : { leatherThicknessMm }),
      features: [
        ...outline.features,
        ...piece.cutOuts.map((p) => cutOut(id(), drawn(p))),
        ...piece.stitchLines.map((p) => drawnStitchLine(id(), drawn(p))),
        ...piece.foldLines.map((p) => foldLine(id(), drawn(p), 'valley')),
        ...piece.markings.map((p) => markingLine(id(), drawn(p), 'alignment')),
      ],
    };
  });
  const add = command({ action: 'import', count: parts.length }, (document) => {
    if (parts.length === 0) return document;
    const project: Project = {
      ...document.project,
      parts: [...document.project.parts, ...parts],
    };
    return {
      project: document.project.parts.length === 0 ? project : moveClear(project, parts),
    };
  });
  return { command: add, partIds: parts.map((part) => part.id) };
}
