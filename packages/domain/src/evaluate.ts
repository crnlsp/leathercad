import {
  checkResourceLimit,
  ResourceLimitError,
  EPS_ANGLE,
  EPS_LENGTH,
  approxGte,
  approxLte,
  approxZero,
  formatNumber,
  type Mm,
  type Radians,
} from '@leathercad/core';
import {
  MatOps,
  PathOps,
  Shapes,
  SegmentOps,
  arc,
  glideMatrix,
  offsetPathTraced,
  subPath,
  Vec2Ops,
  type Mat2x3,
  type OffsetPiece,
  type OpeningLine,
  type Path,
  type Vec2,
} from '@leathercad/geometry';
import { FONT, placedText, type PlacedText } from '@leathercad/typography';

import type {
  AppliedFoldAllowance,
  Derivation,
  Feature,
  FeatureId,
  FeatureSource,
  ExtentRef,
  MeasureRef,
  MeasureSource,
  MirrorAxis,
  ParametricShape,
  Part,
  Project,
  Run,
  SeamId,
} from './feature.js';
import { roleOf } from './feature.js';
import {
  isOpened,
  openAtFold,
  openingMm,
  straightLineOf,
  type OpenedAtFold,
  type OpenedOutline,
} from './foldOpening.js';
import { measureGusset } from './gusset.js';
import {
  fitObstacle,
  fitOutline,
  fitsIn,
  gussetSide,
  type FittedOutline,
  type FittedSeam,
  type GussetInUse,
} from './gussetFit.js';
import { checkProjectSize } from './resourceSize.js';
import { anchorsOf } from './anchors.js';
import { mapAnchorsThroughOffset } from './derivedAnchors.js';
import { placeFromEdge, type FromEdge } from './edgePlacement.js';
import { keepLargestPiece } from './offsetPieces.js';
import { squareTurnOf } from './squareTurn.js';
import { MIN_PITCH_MM, distributeHoles, rowOfHoles, type StitchHoles } from './stitch.js';
import type { LayerRole } from './layerRole.js';
import {
  problem,
  type FoldAllowanceObstacle,
  type GussetFitObstacle,
  type ParameterName,
  type Problem,
  type ProblemLocation,
} from './problems/index.js';

export type ResolvedFeature =
  | {
      readonly ok: true;
      readonly feature: Feature;
      readonly role: LayerRole;
      /**
       * For a hole set this is the line the holes were placed along, not the
       * holes themselves: a `Path` is one contour and eighty holes are eighty
       * circles. The holes travel beside it.
       */
      readonly path: Path;
      /** Present only on a stitch hole set and a row of holes (4.14). */
      readonly holes?: StitchHoles;
      /**
       * Present only on a skive band (9.21): the stretch of the outline it runs
       * along. `path` is its inner edge, which selection and bounds work on;
       * the band is what lies between the two.
       */
      readonly edge?: Path;
      /**
       * Present only on a text label: the words, laid out once in millimetres.
       *
       * The canvas draws the typeface at these positions and the exporters
       * fill the same glyphs as outlines (ADR 0011). `path` is the box the run
       * occupies, which is what selection and bounds work on — the same trick
       * a hole set plays with the line its holes sit on.
       */
      readonly text?: PlacedText;
      /**
       * The feature's durable landmarks, as distances along its own path.
       *
       * Roots read them from their parameters; a derived feature carries its
       * source's, under the **same indices**, mapped by whatever built its
       * geometry (ADR 0010). `null` where an anchor has no image — an inset
       * deep enough to swallow a corner — because dropping it would renumber
       * every anchor after it, which is how a run silently moves to a
       * different edge.
       */
      readonly anchors: readonly (Mm | null)[];
      /**
       * Present only on an outline its fold's allowance opened (9.1b): how much
       * longer it is than it was drawn, and the fold it was drawn with, facing
       * the side that moved.
       */
      readonly opened?: { readonly allowanceMm: Mm; readonly at: OpeningLine };
      /**
       * Present only on a gusset's outline fitted to its seam (9.1c): how much
       * longer it is than it was drawn, below zero when shorter, and where on
       * the drawing, facing the end that moved.
       */
      readonly fitted?: {
        readonly seamId: SeamId;
        readonly changeMm: Mm;
        readonly at: OpeningLine;
      };
      /**
       * What resolving had to give up to succeed — an offset that split and kept
       * its largest piece (E2). Absent when nothing was given up.
       */
      readonly notes?: readonly Problem[];
    }
  | {
      readonly ok: false;
      readonly feature: Feature;
      /** Why, typed (E1). An evaluation outcome from the problem registry. */
      readonly problem: Problem;
      /** The geometry the failure is about, when there is some to point at. */
      readonly location?: ProblemLocation;
    };

export interface ResolvedPart {
  readonly part: Part;
  readonly features: readonly ResolvedFeature[];
  /**
   * How far the rectangle its outline is, was grown from or mirrors is turned
   * (9.37): what its size is read along (`pieceSize`). Worked out here, where
   * an original in another piece is at hand. Absent when it is not turned.
   */
  readonly outlineTurnedRad?: Radians;
}

export interface ResolvedProject {
  readonly project: Project;
  readonly parts: readonly ResolvedPart[];
}

/**
 * What a feature last resolved to, and what it was built from.
 *
 * The document is updated immutably with structural sharing, so an unchanged
 * feature is *literally the same object* between revisions. That makes object
 * identity a near-perfect memoisation key: editing one part leaves the other
 * thirty-nine cached, with no hashing and no invalidation logic to get wrong.
 *
 * Near-perfect, because a **derived** feature can be unchanged and still owe a
 * different answer: widening a panel replaces the cut contour object and
 * leaves the stitch line following it identical. So the entry records the
 * source path it was built from, and a derived feature is only reused when
 * that is the same object too. `from` is undefined for a feature that has no
 * source to drift out from under it.
 */
interface CacheEntry extends Built {
  /**
   * The source's holes, which a mirror reflects. The path is not enough: a
   * hole set's path is the line under it, so a new pitch leaves that object as
   * it was, and the mirror kept the holes of the old one.
   */
  readonly holesFrom: StitchHoles | undefined;
  /**
   * The source's corners, which a run, a place and a mirror are built on. The
   * path is not enough for these either: a rectangle rounded right down one
   * side has four, and drawn as that very path it shows three.
   */
  readonly anchorsFrom: Anchors | undefined;
}

/** A feature's landmarks, as `ResolvedFeature` says them. */
type Anchors = readonly (Mm | null)[];

/** What building a feature makes, and the paths it was built from. */
interface Built {
  readonly from: Path | undefined;
  /**
   * The geometry of everything this feature **references** but is not built
   * from — a mirror's fold, a measurement's two ends — and its corners, which
   * a measurement reads.
   *
   * A referencing feature depends on more than its source, so the entry is
   * only valid while every one of them is unchanged. Without it, moving a fold
   * would leave its counterparts where they were, and moving a corner would
   * leave a dimension reading the old number.
   *
   * A list rather than a slot per kind: 4.8b needed one, 4.10a needs two, and
   * a third special-case field is how a cache quietly stops being correct.
   */
  readonly refsFrom: readonly (Referenced | undefined)[];
  readonly path: Path;
  readonly holes: StitchHoles | undefined;
  readonly text: PlacedText | undefined;
  /** A skive band's edge; absent on everything else. */
  readonly edge?: Path;
  readonly anchors: readonly (Mm | null)[];
  readonly notes: readonly Problem[] | undefined;
}

type Cache = WeakMap<Feature, CacheEntry>;

const cache: Cache = new WeakMap();

/**
 * The same for the drawing a gusset is fitted from (9.1c), where its stitching
 * follows the outline as it was drawn. Its own, or the two would take turns
 * replacing each other's entries, and every revision would build both again.
 */
const cacheAsDrawn: Cache = new WeakMap();

/**
 * Turns the stored, parameter-only project into concrete geometry.
 *
 * **Derived geometry is never persisted** — the file stores parameters and
 * this recomputes on load. That keeps files small, keeps them free of stale
 * data, and means an improved shape constructor silently improves every
 * existing file. See CLAUDE.md invariant 4.
 *
 * Failures are per feature, not per project: one broken shape produces a failed
 * node while everything around it still draws. A blank canvas because of one
 * bad number is the wrong failure mode for a drawing tool. Every failure is a
 * typed problem (E1), never a sentence.
 * An excessive resource request instead refuses the whole operation with
 * ResourceLimitError; there is no partial project an exporter could omit from.
 */
export function evaluate(project: Project): ResolvedProject {
  checkProjectSize(project);
  // A derived feature can follow one in another part — a seam spans two
  // pieces — so the index is built across the whole project, once.
  const byId = new Map<FeatureId, Feature>();
  for (const part of project.parts) {
    for (const feature of part.features) byId.set(feature.id, feature);
  }
  const scope: Scope = {
    byId,
    resolved: new Map(),
    allowances: foldAllowancesIn(project),
    fits: fitsIn(project),
    cache,
    drawn: null,
    holes: 0,
    segments: 0,
  };

  return {
    project,
    parts: project.parts.map((part) => {
      const features = part.features.map((feature) => resolveTop(feature, scope));
      const outline = features.find(
        ({ feature }) => feature.kind === 'cut-contour' && feature.role === 'outer',
      );
      const turned = outline?.ok === true ? turnOf(outline.feature, scope) : undefined;
      return turned === undefined
        ? { part, features }
        : { part, features, outlineTurnedRad: turned };
    }),
  };
}

/**
 * How far the rectangle a feature is, was grown from or mirrors is turned — a
 * drawn outline that is still square (`squareTurnOf`) counts as one;
 * `undefined` when nothing turned it. Asked only of a feature that resolved,
 * so everything it follows is there and goes round in no circle.
 */
function turnOf({ source }: Feature, scope: Scope): Radians | undefined {
  if (source.kind === 'shape') {
    const turned = source.shape.type === 'rect' ? source.shape.rotation : 0;
    // A turn too small to draw (`pathForShape`) is none.
    return approxZero(turned, EPS_ANGLE) ? undefined : turned;
  }
  if (source.kind === 'path') return squareTurnOf(source.path);
  if (source.kind !== 'derived') return undefined;

  const turned = turnOf(scope.byId.get(source.sourceId)!, scope);
  if (source.op.type !== 'mirror') return turned;
  const { axis } = source.op;
  const fold = axis.kind === 'fold' ? scope.resolved.get(scope.byId.get(axis.foldId)!) : undefined;
  const { angleRad } = axisLineOf(axis, fold?.ok === true ? fold.path : undefined)!;
  // A line at θ reflected about one at φ lies at 2φ − θ.
  return 2 * angleRad - (turned ?? 0);
}

/**
 * One evaluation's view of the project: every feature by id, and each feature
 * resolved so far in it.
 *
 * A feature is resolved once an evaluation, then read, rather than walked
 * again for every feature further down a chain that follows it (PERF-015). A
 * resolution depends on the features it follows and nothing else — the
 * `visiting` set only ever decides whether a cycle is thrown, and a thrown
 * cycle is never kept — so whichever walk reaches a feature first, its entry
 * is the one any other would have made.
 */
interface Scope {
  holes: number;
  segments: number;
  readonly byId: ReadonlyMap<FeatureId, Feature>;
  readonly resolved: Map<Feature, ResolvedFeature>;
  /** Each allowance applied, by the id of the outline it opens and of the fold it moves. */
  readonly allowances: ReadonlyMap<FeatureId, AllowanceInUse>;
  /** Each gusset fitted to its seam, by the id of its outline. */
  readonly fits: ReadonlyMap<FeatureId, GussetInUse>;
  readonly cache: Cache;
  /** The same project with no gusset fitted, once a fit has asked for it. */
  drawn: Scope | null;
}

/**
 * A problem travelling up the stack from wherever evaluation found it.
 *
 * Evaluation is recursive and the failure is discovered deep inside it, so it
 * is thrown rather than threaded through every return — but what is thrown is
 * the typed problem, not a sentence to be parsed back later.
 */
class Failure extends Error {
  readonly problem: Problem;
  readonly location: ProblemLocation | undefined;

  constructor(problem: Problem, location?: ProblemLocation) {
    super(problem.code);
    this.problem = problem;
    this.location = location;
  }
}

/**
 * Thrown through the intermediate frames rather than being wrapped.
 *
 * A source that merely failed produces `SOURCE_FAILED`, which is the right thing
 * to say. A cycle is different: the wrapper would hide the only fact that helps,
 * so it travels to the top intact. S3 makes this unreachable through commands
 * and the loader; it stays as a guard.
 */
class CycleError extends Failure {}

function resolveTop(feature: Feature, scope: Scope): ResolvedFeature {
  try {
    return resolveFeature(feature, scope, new Set());
  } catch (error) {
    // Re-subjected: the cycle was found on some feature further along the
    // loop, but this is the one being reported.
    if (error instanceof CycleError) {
      return { ok: false, feature, problem: problem('CYCLE', about(feature)) };
    }
    return failed(feature, error);
  }
}

function resolveFeature(feature: Feature, scope: Scope, visiting: Set<FeatureId>): ResolvedFeature {
  const known = scope.resolved.get(feature);
  if (known !== undefined) return known;

  let resolved: ResolvedFeature;
  try {
    // Inside the try: asking for the source can fail, and that failure belongs
    // to this feature, not to whichever feature asked for this one.
    const entry = drawnEntry(feature, scope, visiting);
    const allowance = scope.allowances.get(feature.id);
    const fit = scope.fits.get(feature.id);
    resolved =
      fit !== undefined
        ? fittedEntry(feature, entry, fit, scope)
        : allowance === undefined
          ? hit(feature, entry)
          : openedEntry(feature, entry, allowance, scope, visiting);
  } catch (error) {
    if (error instanceof CycleError) throw error;
    resolved = failed(feature, error);
  }
  if (resolved.ok) {
    // Cache hits and mirrored sets consume the same aggregate budget as new sets.
    scope.holes += resolved.holes?.count ?? 0;
    scope.segments += resolved.path.segments.length;
    checkResourceLimit('holes', scope.holes);
    checkResourceLimit('segments', scope.segments);
  }
  scope.resolved.set(feature, resolved);
  return resolved;
}

/** A feature as its own source makes it, before a fold's allowance moves it. */
function drawnEntry(feature: Feature, scope: Scope, visiting: Set<FeatureId>): CacheEntry {
  const source = resolvedSourceOf(feature, scope, visiting);
  const from = source?.path;
  const referenced = referencedOf(feature, scope, visiting);
  const holesFrom = source?.holes;
  const anchorsFrom = source?.anchors;
  const cached = scope.cache.get(feature);
  if (
    cached !== undefined &&
    cached.from === from &&
    cached.holesFrom === holesFrom &&
    sameAnchors(cached.anchorsFrom, anchorsFrom) &&
    sameRefs(cached.refsFrom, referenced)
  ) {
    return cached;
  }
  const built = { ...build(feature, source, referenced, scope.holes), holesFrom, anchorsFrom };
  scope.cache.set(feature, built);
  return built;
}

/** An outline with its fold's allowance (9.1b), and the piece both are in. */
interface AllowanceInUse {
  readonly project: Project;
  readonly part: Part;
  readonly outline: OpenedOutline;
}

/** Every allowance applied, by the id of its outline and by the id of its fold. */
function foldAllowancesIn(project: Project): ReadonlyMap<FeatureId, AllowanceInUse> {
  const found = new Map<FeatureId, AllowanceInUse>();
  for (const part of project.parts) {
    for (const outline of part.features) {
      if (!isOpened(outline)) continue;
      const use = { project, part, outline };
      found.set(outline.id, use);
      found.set(outline.foldAllowance.foldId, use);
    }
  }
  return found;
}

/**
 * What an outline opened to, and what it was opened from: its drawn path, its
 * fold's, and how far. Kept like `cache`, so an unchanged opened outline is the
 * same path between revisions and nothing that follows it is built again.
 */
interface OpeningEntry {
  readonly drawn: Path;
  readonly fold: Path;
  readonly allowanceMm: Mm;
  readonly result: OpenedAtFold | FoldAllowanceObstacle;
}

const openings = new WeakMap<Feature, OpeningEntry>();

/**
 * An outline or its fold, moved by the allowance the outline is opened by.
 *
 * The two are asked for in either order, so each works out the same opening
 * from both as drawn. One that cannot be opened fails by name, with the drawn
 * outline to point at, and its fold stays where it was drawn.
 */
function openedEntry(
  feature: Feature,
  entry: CacheEntry,
  { project, part, outline }: AllowanceInUse,
  scope: Scope,
  visiting: Set<FeatureId>,
): ResolvedFeature {
  const { foldId, side } = outline.foldAllowance;
  const isOutline = feature.id === outline.id;
  const fold = scope.byId.get(foldId);
  // S2 makes this unreachable from a command or a loaded file.
  if (fold === undefined) throw new Failure(problem('SOURCE_MISSING', about(outline)));

  const other = isOutline ? fold : outline;
  let drawn: CacheEntry;
  visiting.add(feature.id);
  try {
    drawn = drawnEntry(other, scope, visiting);
  } catch (error) {
    if (error instanceof CycleError) throw error;
    // A fold with nothing to show for itself is reported on the fold.
    if (!isOutline) return hit(feature, entry);
    const names = { sourceId: fold.id, sourceName: fold.name };
    throw new Failure(problem('SOURCE_FAILED', { ...about(outline), ...names }));
  } finally {
    visiting.delete(feature.id);
  }

  const [outlineDrawn, foldDrawn] = isOutline ? [entry, drawn] : [drawn, entry];
  const allowanceMm = openingMm(project, part, foldId);
  const opened =
    typeof allowanceMm === 'string'
      ? allowanceMm
      : openingOf(outline, outlineDrawn, foldDrawn.path, side, allowanceMm);
  if (typeof opened === 'string') {
    if (!isOutline) return hit(feature, entry);
    throw new Failure(
      problem('FOLD_ALLOWANCE_NOT_APPLIED', {
        ...about(outline),
        foldId,
        foldName: fold.name,
        why: opened,
      }),
      { kind: 'path', path: outlineDrawn.path },
    );
  }
  if (!isOutline) return hit(feature, { ...entry, path: opened.foldPath });
  return {
    ...hit(feature, { ...entry, path: opened.path, anchors: opened.anchors }),
    opened: { allowanceMm: opened.allowanceMm, at: opened.at },
  };
}

/** The opening, worked out once for the same outline, fold and allowance. */
function openingOf(
  outline: OpenedOutline,
  drawn: CacheEntry,
  fold: Path,
  side: AppliedFoldAllowance['side'],
  allowanceMm: Mm,
): OpenedAtFold | FoldAllowanceObstacle {
  const known = openings.get(outline);
  if (
    known !== undefined &&
    known.drawn === drawn.path &&
    known.fold === fold &&
    Object.is(known.allowanceMm, allowanceMm)
  ) {
    return known.result;
  }
  const result = openAtFold(drawn, fold, side, allowanceMm);
  openings.set(outline, { drawn: drawn.path, fold, allowanceMm, result });
  return result;
}

/**
 * A gusset's outline, fitted to its seam (9.1c).
 *
 * What it must be is measured on the project with no gusset fitted, so the
 * outline's own stitching can be read before it follows the fit, and nothing
 * goes round in a circle. One that cannot be fitted fails by name, with the
 * drawn outline to point at.
 */
function fittedEntry(
  feature: Feature,
  entry: CacheEntry,
  use: GussetInUse,
  scope: Scope,
): ResolvedFeature {
  const drawn = (scope.drawn ??= {
    byId: scope.byId,
    resolved: new Map(),
    allowances: scope.allowances,
    fits: new Map(),
    cache: cacheAsDrawn,
    drawn: null,
    holes: 0,
    segments: 0,
  });
  const find = (id: FeatureId): Resolved | undefined => {
    const wanted = drawn.byId.get(id);
    const found = wanted === undefined ? undefined : resolveTop(wanted, drawn);
    return found?.ok === true ? found : undefined;
  };

  const { seam } = use;
  const measured = measureGusset(use.project, seam, find)!;
  const obstacle = fitObstacle(use, scope.fits) ?? ('why' in measured ? measured.why : null);
  // The line is there: `measureGusset` read it.
  const line = find(gussetSide(seam).holeSetId)?.path;
  const fitted =
    obstacle ??
    ('why' in measured || line === undefined
      ? 'side-missing'
      : fitOf(feature, entry, line, measured.run, seam, measured.reading.differenceMm));
  if (typeof fitted === 'string') {
    const panel = use.project.parts.find((part) =>
      part.features.some((f) => f.id === (seam.gusset.side === 'a' ? seam.b : seam.a).holeSetId),
    );
    throw new Failure(
      problem('GUSSET_NOT_FITTED', {
        ...about(feature),
        seamId: seam.id,
        gussetName: use.part.name,
        panelName: panel?.name ?? '',
        why: fitted,
      }),
      { kind: 'path', path: entry.path },
    );
  }
  return {
    ...hit(feature, { ...entry, path: fitted.path, anchors: fitted.anchors }),
    fitted: { seamId: seam.id, changeMm: fitted.changeMm, at: fitted.at },
  };
}

/** What an outline was fitted from, kept as `OpeningEntry` is and for the same reason. */
interface FitEntry {
  readonly drawn: Path;
  /** The line the stretch lies on, the seam that names it, and its two ends. */
  readonly line: Path;
  readonly seam: FittedSeam;
  readonly startsAt: Vec2 | undefined;
  readonly endsAt: Vec2 | undefined;
  readonly differenceMm: Mm;
  readonly result: FittedOutline | GussetFitObstacle;
}

const fittings = new WeakMap<Feature, FitEntry>();

/** The fit, worked out once for the same outline, stretch and difference. */
function fitOf(
  outline: Feature,
  drawn: CacheEntry,
  line: Path,
  run: Path,
  seam: FittedSeam,
  differenceMm: Mm,
): FittedOutline | GussetFitObstacle {
  const [startsAt, endsAt] = [PathOps.start(run) ?? undefined, PathOps.end(run) ?? undefined];
  const known = fittings.get(outline);
  if (
    known !== undefined &&
    known.drawn === drawn.path &&
    known.line === line &&
    known.seam === seam &&
    samePoint(known.startsAt, startsAt) &&
    samePoint(known.endsAt, endsAt) &&
    Object.is(known.differenceMm, differenceMm)
  ) {
    return known.result;
  }
  const result = fitOutline(drawn, run, seam.gusset.fit, differenceMm);
  fittings.set(outline, { drawn: drawn.path, line, seam, startsAt, endsAt, differenceMm, result });
  return result;
}

/** The same point to the last bit: what a cache may reuse, not a measurement. */
function samePoint(a: Vec2 | undefined, b: Vec2 | undefined): boolean {
  return a === undefined || b === undefined ? a === b : Object.is(a.x, b.x) && Object.is(a.y, b.y);
}

type Resolved = Extract<ResolvedFeature, { ok: true }>;

function hit(feature: Feature, entry: CacheEntry): Resolved {
  return {
    ok: true,
    feature,
    role: roleOf(feature),
    path: entry.path,
    anchors: entry.anchors,
    ...(entry.holes === undefined ? {} : { holes: entry.holes }),
    ...(entry.edge === undefined ? {} : { edge: entry.edge }),
    ...(entry.text === undefined ? {} : { text: entry.text }),
    ...(entry.notes === undefined ? {} : { notes: entry.notes }),
  };
}

/**
 * The failed node for anything thrown while building `feature`.
 *
 * A `Failure` carries its problem. Anything else came from the geometry layer
 * without the domain having checked for it first, and becomes
 * `GEOMETRY_FAILED` — typed, so E1 holds, but a gap: each one met in a test is
 * a check the domain should be making itself.
 */
function failed(feature: Feature, error: unknown): ResolvedFeature {
  // Refuse the operation whole. Turning this into a failed feature would let
  // a partial pattern reach paper after its holes had been dropped.
  if (error instanceof ResourceLimitError) throw error;
  if (error instanceof Failure) {
    return error.location === undefined
      ? { ok: false, feature, problem: error.problem }
      : { ok: false, feature, problem: error.problem, location: error.location };
  }

  const detail = error instanceof Error ? error.message : String(error);
  return { ok: false, feature, problem: problem('GEOMETRY_FAILED', { ...about(feature), detail }) };
}

/**
 * The geometry of the fold a mirror is folded about, or `undefined`.
 *
 * The **references** edge, resolved at evaluation exactly as the *derives*
 * edge is — which is what makes moving the fold move every counterpart that
 * tracks it. Nothing is cached across a change to it: the cache entry records
 * this path and is discarded when it differs.
 *
 * A missing fold is refused here rather than allowed to produce a mirror about
 * nothing. S2 makes it unreachable from a command or a loaded file; this is
 * the guard behind that.
 */
/**
 * The geometry of everything this feature references, in a fixed order.
 *
 * One list, whatever the kind, so the cache and the builders agree about what
 * index means what: a mirror's fold is `[0]`; a measurement's ends are `[0]`
 * and `[1]`.
 */
/** A referenced feature, resolved: its geometry **and** its anchors. */
interface Referenced {
  readonly path: Path;
  readonly anchors: Anchors;
}

function referencedOf(
  feature: Feature,
  scope: Scope,
  visiting: Set<FeatureId>,
): readonly (Referenced | undefined)[] {
  if (feature.kind === 'text-label') return [];

  if (feature.source.kind === 'measurement') {
    const { a, b } = feature.source;
    return [
      referencedOne(feature, a.featureId, scope, visiting),
      referencedOne(feature, b.featureId, scope, visiting),
    ];
  }

  const fold = foldPathOf(feature, scope, visiting);
  // A mirror folds about its line, and names no corner of it.
  return [fold === undefined ? undefined : { path: fold, anchors: [] }];
}

/** Whether two reference lists name the same geometry and corners, entry for entry. */
function sameRefs(
  a: readonly (Referenced | undefined)[],
  b: readonly (Referenced | undefined)[],
): boolean {
  return (
    a.length === b.length &&
    a.every((ref, i) => ref?.path === b[i]?.path && sameAnchors(ref?.anchors, b[i]?.anchors))
  );
}

/** The same corners to the last bit: what a cache may reuse, not a measurement. */
function sameAnchors(a: Anchors | undefined, b: Anchors | undefined): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  return a.length === b.length && a.every((at, i) => Object.is(at, b[i]));
}

/**
 * One referenced feature's geometry, resolved the way a source is.
 *
 * Followed through the same `visiting` set, so a cycle through a reference is
 * caught by the same guard the derivation edge uses (S3 across both kinds).
 */
function referencedOne(
  feature: Feature,
  refId: FeatureId,
  scope: Scope,
  visiting: Set<FeatureId>,
): Referenced {
  const target = scope.byId.get(refId);
  if (target === undefined) throw new Failure(problem('MEASURE_REF_MISSING', about(feature)));

  if (visiting.has(target.id)) throw new CycleError(problem('CYCLE', about(feature)));
  visiting.add(target.id);
  try {
    const resolved = resolveFeature(target, scope, visiting);
    if (!resolved.ok) {
      throw new Failure(
        problem('SOURCE_FAILED', {
          ...about(feature),
          sourceId: target.id,
          sourceName: target.name,
        }),
      );
    }
    return { path: resolved.path, anchors: resolved.anchors };
  } finally {
    visiting.delete(target.id);
  }
}

function foldPathOf(feature: Feature, scope: Scope, visiting: Set<FeatureId>): Path | undefined {
  if (feature.kind === 'text-label' || feature.source.kind !== 'derived') return undefined;
  const op = feature.source.op;
  if (op.type !== 'mirror' || op.axis.kind !== 'fold') return undefined;

  const fold = scope.byId.get(op.axis.foldId);
  if (fold === undefined) {
    throw new Failure(
      problem('MIRROR_FOLD_MISSING', { ...about(feature), foldId: op.axis.foldId }),
    );
  }

  // Following it the same way a source is followed, so a cycle through the
  // reference is caught by the same guard (S3 across both edge kinds).
  if (visiting.has(fold.id)) throw new CycleError(problem('CYCLE', about(feature)));
  visiting.add(fold.id);
  try {
    const resolved = resolveFeature(fold, scope, visiting);
    if (!resolved.ok) {
      throw new Failure(
        problem('SOURCE_FAILED', {
          ...about(feature),
          sourceId: fold.id,
          sourceName: fold.name,
        }),
      );
    }
    return resolved.path;
  } finally {
    visiting.delete(fold.id);
  }
}

/**
 * The transform a mirror op describes, whichever kind of axis it has.
 *
 * A `line` axis carries its own numbers. A `fold` axis is **the infinite line
 * through the fold's path**, which is why that path has to be straight: one
 * segment of a bent fold is a silent guess about which part of the piece is
 * being mirrored, and silent guesses on a pattern about to be cut are the
 * worst failure this can produce.
 */
function mirrorMatrix(axis: MirrorAxis, glideMm: Mm, foldFrom: Path | undefined): Mat2x3 {
  if (axis.kind === 'line') return glideMatrix(axis.origin, axis.angleRad, glideMm);

  const line = axisLineOf(axis, foldFrom);
  if (line === null) throw new Failure(problem('FOLD_NOT_STRAIGHT', {}));

  // No glide about a fold: it would slide one half of the piece along the
  // spine relative to the other.
  return glideMatrix(line.origin, line.angleRad, 0);
}

/** The line a mirror reflects about, or `null` for a fold that does not lie on one. */
function axisLineOf(
  axis: MirrorAxis,
  foldFrom: Path | undefined,
): { readonly origin: Vec2; readonly angleRad: Radians } | null {
  if (axis.kind === 'line') return axis;
  // `foldPathOf` threw if it was missing, so this is only reachable with one.
  const line = straightLineOf(foldFrom!);
  return line === null ? null : { origin: line.origin, angleRad: Vec2Ops.angleOf(line.direction) };
}

/**
 * What this feature is built *from*, resolved, or undefined if it stands alone.
 *
 * The whole resolved source rather than only its path, because a derived
 * feature inherits its source's **anchors** as well as its geometry (ADR
 * 0010). Resolving is memoised, so asking on every evaluation costs a map
 * lookup per link, not a recomputation.
 */
function resolvedSourceOf(
  feature: Feature,
  scope: Scope,
  visiting: Set<FeatureId>,
): Extract<ResolvedFeature, { ok: true }> | undefined {
  if (feature.source.kind !== 'derived') return undefined;
  return followSource(feature, feature.source.sourceId, scope, visiting);
}

function build(
  feature: Feature,
  resolvedSource: Extract<ResolvedFeature, { ok: true }> | undefined,
  refsFrom: readonly (Referenced | undefined)[],
  usedHoles: number,
): Built {
  const invalid = parameterProblem(feature);
  if (invalid !== null) throw new Failure(invalid);

  const from = resolvedSource?.path;
  const source: FeatureSource = feature.source;

  switch (source.kind) {
    case 'path': {
      const path = source.path;
      return {
        from,
        refsFrom,
        path,
        holes: undefined,
        text: undefined,
        anchors: anchorsOf(source, path),
        notes: undefined,
      };
    }
    case 'shape': {
      const path = pathForShape(source.shape);
      return {
        from,
        refsFrom,
        path,
        holes: undefined,
        text: undefined,
        anchors: anchorsOf(source, path),
        notes: undefined,
      };
    }
    case 'measurement': {
      const drawn = drawMeasurement(feature, source, refsFrom[0]!, refsFrom[1]!);
      return {
        from,
        refsFrom,
        path: drawn.path,
        holes: undefined,
        text: drawn.text,
        // Nothing measures a measurement.
        anchors: [],
        notes: undefined,
      };
    }
    case 'text': {
      const placed = placedText(source.text, source.sizeMm, source.at, {
        rotationRad: source.rotationRad,
      });
      return {
        from,
        refsFrom,
        path: textBox(placed),
        holes: undefined,
        text: placed,
        anchors: [],
        notes: undefined,
      };
    }
    case 'derived': {
      // `from` is the resolved source; `resolvedSourceOf` threw if it failed.
      const sourcePath = from!;
      const sourceAnchors = resolvedSource!.anchors;

      if (source.op.type === 'mirror') {
        // The counterpart is the source, reflected and placed. Everything it
        // has comes from the source: the path, the holes if it has them, and
        // the anchors.
        //
        // Note that a mirrored **hole set** gets its holes here rather than
        // from `distributeHoles` — so this is the second place a `holes` field
        // is produced, and deliberately so. Redistributing along the mirrored
        // line could yield a different count from a rounding difference, and
        // two panels sewn together must have the same number of holes. A
        // reflection cannot lose one.
        const m = mirrorMatrix(source.op.axis, source.op.glideMm, refsFrom[0]?.path);
        const holes = resolvedSource!.holes;
        const edge = resolvedSource!.edge;
        checkResourceLimit('holes', usedHoles + (holes?.count ?? 0));

        return {
          from,
          refsFrom,
          path: PathOps.transform(sourcePath, m),
          holes:
            holes === undefined
              ? undefined
              : {
                  ...holes,
                  // The vertex order is kept (see `anchors` below), so a hole
                  // keeps its arc length, run and ordinal; only where it is and
                  // which way the line runs there change.
                  holes: holes.holes.map((hole) => ({
                    ...hole,
                    point: MatOps.apply(m, hole.point),
                    tangent: MatOps.applyDirection(m, hole.tangent),
                  })),
                },
          text: undefined,
          // A skive band's edge is reflected with it, so the counterpart is
          // hatched as the original is.
          ...(edge === undefined ? {} : { edge: PathOps.transform(edge, m) }),
          // The image path's vertices are the source's reflected **in the same
          // order**, so each edge is the image of the corresponding edge with
          // the same length: the arc-length parameterisation is identical and
          // an anchor at s is still at s. Nothing goes missing — a reflection
          // loses nothing (ADR 0010).
          anchors: sourceAnchors,
          notes: undefined,
        };
      }

      if (source.op.type === 'stitch-holes' || source.op.type === 'hole-row') {
        // The holes are the output, but a feature still needs a path — for
        // selection, for a bounding box, for fitting the view. It is the line
        // they were placed along, so it carries that line's anchors unchanged
        // (ADR 0010): the holes on a corner are still on that corner.
        return {
          from,
          refsFrom,
          path: sourcePath,
          holes:
            source.op.type === 'stitch-holes'
              ? withIron(distributeHoles(sourcePath, source.op, usedHoles), source.op)
              : rowOfHoles(sourcePath, source.op, usedHoles),
          text: undefined,
          anchors: sourceAnchors,
          notes: undefined,
        };
      }

      if (source.op.type === 'from-edge') {
        return {
          from,
          refsFrom,
          path: holeFromEdge(feature, resolvedSource!, source.op),
          holes: undefined,
          text: undefined,
          // A round hole has no corners, wherever it was measured from.
          anchors: [],
          notes: undefined,
        };
      }

      // A skive band's inner edge is the inset a stitch line at its width
      // would take (E6): the same run, the same Tier-1 offset, refused by the
      // same name where that cannot be made.
      const op =
        source.op.type === 'skive-band'
          ? { distanceMm: source.op.widthMm, side: 'inward' as const, run: source.op.run }
          : source.op;
      const offset = applyDerivation(
        feature,
        resolvedSource!.feature,
        sourcePath,
        sourceAnchors,
        op,
      );
      return {
        from,
        refsFrom,
        path: offset.path,
        holes: undefined,
        text: undefined,
        ...(source.op.type === 'skive-band' ? { edge: offset.followed } : {}),
        anchors: offset.anchors,
        notes: offset.notes,
      };
    }
  }
}

/**
 * The dimension line, its extension lines, and the number over it.
 *
 * The **value is read here, every time** (X6): it is never stored, so it
 * cannot drift from the geometry the way a label typed once does. That is the
 * whole reason a dimension is worth more than a label, and the reason the
 * measurement carries a `precision` rather than a string.
 *
 * Laid out in millimetres in the vendored typeface (ADR 0011), so what is on
 * screen is what prints.
 */
function drawMeasurement(
  feature: Feature,
  source: MeasureSource,
  refA: Referenced,
  refB: Referenced,
): { path: Path; text: PlacedText } {
  const a = refPoint(feature, refA, source.a);
  const b = refPoint(feature, refB, source.b);

  // What the dimension reads between, which for a horizontal or vertical one
  // is the pair projected onto that axis.
  const [from, to] =
    source.measure === 'horizontal'
      ? [a, { x: b.x, y: a.y }]
      : source.measure === 'vertical'
        ? [a, { x: a.x, y: b.y }]
        : [a, b];

  const valueMm = Math.hypot(to.x - from.x, to.y - from.y);

  // The dimension line sits `offsetMm` off to one side, along the normal of
  // what it measures; the extension lines reach back to the places named.
  const span = Math.hypot(to.x - from.x, to.y - from.y);
  const unit = approxZero(span, EPS_LENGTH)
    ? { x: 0, y: 1 }
    : { x: (to.x - from.x) / span, y: (to.y - from.y) / span };
  const normal = { x: -unit.y, y: unit.x };
  const off = (p: Vec2): Vec2 => ({
    x: p.x + normal.x * source.offsetMm,
    y: p.y + normal.y * source.offsetMm,
  });

  const fromOff = off(from);
  const toOff = off(to);

  const path: Path = {
    closed: false,
    segments: [
      // The two extension lines, then the dimension line between them.
      { kind: 'line', a, b: fromOff },
      { kind: 'line', a: fromOff, b: toOff },
      { kind: 'line', a: toOff, b },
    ],
  };

  const label = formatNumber(valueMm, source.precision);
  const midpoint = { x: (fromOff.x + toOff.x) / 2, y: (fromOff.y + toOff.y) / 2 };
  // Reading along the dimension line, and never upside down — a number a maker
  // has to tilt their head for is a number they misread.
  const along = Math.atan2(unit.y, unit.x);
  const rotationRad = along > Math.PI / 2 || along < -Math.PI / 2 ? along + Math.PI : along;

  // Centred on the line, its figures across it, so the number breaks the line
  // as drafting sets it (4.10b): the baseline half a capital below the line,
  // as the board sets its own number.
  const halfCapital = ((FONT.capHeight / FONT.unitsPerEm) * MEASUREMENT_TEXT_MM) / 2;
  const baseline = {
    x: midpoint.x + Math.sin(rotationRad) * halfCapital,
    y: midpoint.y - Math.cos(rotationRad) * halfCapital,
  };
  const placed = placedText(label, MEASUREMENT_TEXT_MM, baseline, {
    rotationRad,
    align: 'centre',
  });

  return { path, text: placed };
}

/** How big a dimension's number is set, in millimetres on the sheet. */
const MEASUREMENT_TEXT_MM = 3;

/** Where one end of a dimension is, as a point. */
function refPoint(feature: Feature, ref: Referenced, at: MeasureRef): Vec2 {
  switch (at.kind) {
    case 'anchor':
      return anchorPoint(feature, ref, at.anchor);
    case 'extent':
      return extentPoint(feature, ref, at);
  }
}

/**
 * A corner of the box the referenced outline fills (Q15): its exact bounds,
 * arcs and curves to where they reach rather than their control points, so
 * an overall dimension reads the leather to cut.
 */
function extentPoint(feature: Feature, ref: Referenced, at: ExtentRef): Vec2 {
  const box = PathOps.bbox(ref.path);
  // An outline with nothing in it has no size to read: nothing is there.
  if (box === null) throw new Failure(problem('MEASURE_REF_MISSING', about(feature)));
  return { x: at.x === 'min' ? box.minX : box.maxX, y: at.y === 'min' ? box.minY : box.maxY };
}

/**
 * Where an anchor is, as a point.
 *
 * A missing anchor **fails the measurement** and never attaches to a
 * neighbour (E4): a dimension that quietly moved to the next corner along
 * would read as authoritative while measuring something nobody asked about.
 */
function anchorPoint(feature: Feature, ref: Referenced, anchor: number): Vec2 {
  const at = ref.anchors[anchor];

  // Missing, not moved (E4). An inset deep enough to swallow a corner removes
  // that anchor, and a dimension that slid to the next one along would read as
  // authoritative while measuring something nobody asked about.
  if (at === undefined || at === null) {
    throw new Failure(
      problem('ANCHOR_MISSING', {
        ...about(feature),
        anchor,
        available: ref.anchors.length,
      }),
    );
  }

  const found = PathOps.measure(ref.path).locate(at);
  return SegmentOps.pointAt(ref.path.segments[found.segmentIndex]!, found.t);
}

/**
 * Rebuilds a derived feature from the one it follows.
 *
 * Recursive rather than scheduled: the chain is two links deep and each node
 * has one source, so a topological pass would be machinery without a job.
 *
 * A failed source yields **one** `SOURCE_FAILED` here rather than the root
 * cause repeated down the chain — one problem, one entry in the panel (E3).
 */
function followSource(
  feature: Feature,
  sourceId: FeatureId,
  scope: Scope,
  visiting: Set<FeatureId>,
): Extract<ResolvedFeature, { ok: true }> {
  // The source is already being resolved further up the stack, so following it
  // would come straight back here.
  if (visiting.has(sourceId) || sourceId === feature.id) {
    throw new CycleError(problem('CYCLE', about(feature)));
  }

  const from = scope.byId.get(sourceId);
  if (from === undefined) throw new Failure(problem('SOURCE_MISSING', about(feature)));

  visiting.add(feature.id);
  let resolved: ResolvedFeature;
  try {
    resolved = resolveFeature(from, scope, visiting);
  } finally {
    visiting.delete(feature.id);
  }

  if (!resolved.ok) {
    throw new Failure(
      problem('SOURCE_FAILED', { ...about(feature), sourceId: from.id, sourceName: from.name }),
    );
  }

  return resolved;
}

/**
 * Inward is a domain concept; the geometry layer only knows left and right.
 *
 * On a counter-clockwise ring, left of travel is inward — so the sign depends
 * on the winding of the contour being followed. The domain reads that winding
 * rather than normalising it (`docs/geometry.md` §6.4).
 */
function applyDerivation(
  feature: Feature,
  followedFeature: Feature,
  sourcePath: Path,
  sourceAnchors: readonly (Mm | null)[],
  op: Pick<Extract<Derivation, { type: 'offset' }>, 'distanceMm' | 'side' | 'run'>,
): {
  path: Path;
  followed: Path;
  anchors: readonly (Mm | null)[];
  notes: readonly Problem[] | undefined;
} {
  const followed = runOf(feature, sourcePath, sourceAnchors, op.run);
  const at: ProblemLocation = { kind: 'path', path: followed };

  const inwardIsLeft = !sourcePath.closed || PathOps.signedArea(sourcePath) > 0;
  const towardsInside = op.side === 'inward' ? 1 : -1;

  // D6: inward means **into the leather**, not into the shape. A part's
  // material is inside its outline and *outside* every cut-out, so a stitch
  // line round a thumb slot runs away from the hole — into the part — while
  // the same inset round the outline runs into it. Without this the stitching
  // for a slot would be drawn across the gap it is meant to edge.
  const towardsMaterial =
    followedFeature.kind === 'cut-contour' && followedFeature.role === 'inner' ? -1 : 1;

  const distance = op.distanceMm * towardsInside * towardsMaterial * (inwardIsLeft ? 1 : -1);

  const pieces = offsetPathTraced(followed, distance, { join: 'round' });
  if (pieces.length === 0) {
    throw new Failure(
      problem('OFFSET_COLLAPSED', { ...about(feature), distanceMm: op.distanceMm, side: op.side }),
      at,
    );
  }

  // Nothing is dropped without a diagnostic (E2).
  const { kept, dropped } = keepLargestPiece(pieces.map((piece) => piece.path));
  const keptPiece = pieces.find((piece) => piece.path === kept)!;

  return {
    path: kept,
    followed,
    // The source's anchors, under the same indices, mapped by the offset's own
    // trace rather than looked for again in the result (ADR 0010).
    anchors: anchorsOnRun(sourceAnchors, sourcePath, followed, op.run, keptPiece),
    notes:
      dropped < 1
        ? undefined
        : [problem('OFFSET_SPLIT', { ...about(feature), droppedPieces: dropped })],
  };
}

/**
 * The hole a place measured from an edge makes (9.24a). A side that is gone or
 * straight no longer fails it by name, pointing at the side, and never finds
 * another edge nearby (E4).
 */
function holeFromEdge(feature: Feature, followed: Resolved, op: FromEdge): Path {
  const { path, anchors, feature: contour } = followed;
  // The compatibility table lets a place follow a cut contour alone (S4).
  const role = contour.kind === 'cut-contour' ? contour.role : 'outer';
  const centre = placeFromEdge({ path, anchors, role }, op);
  if (typeof centre !== 'string') return Shapes.circle(centre, op.radiusMm);

  const from = anchors[op.edge] ?? null;
  const to = anchors[(op.edge + 1) % anchors.length] ?? null;
  const side = from === null || to === null ? path : subPath(path, from, to);
  throw new Failure(
    problem('HOLE_NOT_PLACED', {
      ...about(feature),
      sourceName: contour.name,
      edge: op.edge,
      corners: anchors.length,
      why: centre,
    }),
    { kind: 'path', path: side },
  );
}

/**
 * The source's anchors as they land on the offset.
 *
 * A whole run keeps them all. A partial run keeps the ones it actually covers,
 * re-based to the stretch it followed — including its two ends, which are
 * themselves corners of the source and the most useful things to name on a
 * seam that stops short.
 */
function anchorsOnRun(
  sourceAnchors: readonly (Mm | null)[],
  sourcePath: Path,
  followed: Path,
  run: Run,
  piece: OffsetPiece,
): readonly (Mm | null)[] {
  if (run.kind === 'whole') {
    return mapAnchorsThroughOffset(sourceAnchors, sourcePath, piece);
  }

  const total = PathOps.length(sourcePath);
  const runLength = PathOps.length(followed);
  const from = sourceAnchors[run.fromAnchor];
  // `runOf` already refused a run whose ends are not there, so this cannot
  // happen; answering with "all missing" rather than a guess keeps it true if
  // that order ever changes.
  if (from === null || from === undefined) return sourceAnchors.map(() => null);

  // A run may wrap through the path's start, so how far along it an anchor
  // sits is measured the way `subPath` walks it. An anchor the run does not
  // reach is missing from the derived feature — in its own place, so the ones
  // after it keep their numbers.
  const within = sourceAnchors.map((anchor) => {
    if (anchor === null) return null;
    const ahead = anchor - from;
    const local = ahead < 0 ? ahead + total : ahead;
    return local <= runLength + EPS_LENGTH ? local : null;
  });

  return mapAnchorsThroughOffset(within, followed, piece);
}

/**
 * The stretch of the source a derivation follows.
 *
 * A whole run is the source path itself, closed and all. A partial run is the
 * stretch between two anchors — the seam on three sides of a pocket, which is
 * the ordinary case rather than the exception. A named anchor that is not there
 * fails (E4); it never re-targets to a neighbour.
 */
function runOf(
  feature: Feature,
  sourcePath: Path,
  anchors: readonly (Mm | null)[],
  run: Run,
): Path {
  if (run.kind === 'whole') return sourcePath;

  const from = anchors[run.fromAnchor] ?? undefined;
  const to = anchors[run.toAnchor] ?? undefined;

  if (from === undefined || to === undefined) {
    throw new Failure(
      problem('ANCHOR_MISSING', {
        ...about(feature),
        anchor: Math.max(run.fromAnchor, run.toAnchor),
        available: anchors.length,
      }),
      { kind: 'path', path: sourcePath },
    );
  }

  return subPath(sourcePath, from, to);
}

/**
 * The first parameter of a feature that no geometry could be built from.
 *
 * Checked by the domain before geometry is asked, so the failure names the
 * parameter the user typed — "the width" — instead of surfacing the geometry
 * layer's guard, which speaks in function names.
 */
function parameterProblem(feature: Feature): Problem | null {
  const checks: Array<[ParameterName, number, Requirement]> = [];
  const source = feature.source;

  switch (source.kind) {
    case 'path':
      break;
    case 'shape': {
      const shape = source.shape;
      switch (shape.type) {
        case 'rect':
          checks.push(
            ['position', shape.origin.x, 'finite'],
            ['position', shape.origin.y, 'finite'],
            ['width', shape.width, 'finite'],
            ['height', shape.height, 'finite'],
            ['rotation', shape.rotation, 'finite'],
            ['corner radius', shape.radii.bottomLeft, 'non-negative'],
            ['corner radius', shape.radii.bottomRight, 'non-negative'],
            ['corner radius', shape.radii.topRight, 'non-negative'],
            ['corner radius', shape.radii.topLeft, 'non-negative'],
          );
          break;
        case 'circle':
          checks.push(
            ['position', shape.centre.x, 'finite'],
            ['position', shape.centre.y, 'finite'],
            ['radius', shape.radius, 'non-negative'],
          );
          break;
        case 'arc':
          checks.push(
            ['position', shape.centre.x, 'finite'],
            ['position', shape.centre.y, 'finite'],
            ['radius', shape.radius, 'non-negative'],
            ['start angle', shape.startAngle, 'finite'],
            ['sweep', shape.sweepAngle, 'finite'],
          );
          break;
      }
      break;
    }
    case 'text':
      checks.push(
        ['position', source.at.x, 'finite'],
        ['position', source.at.y, 'finite'],
        ['text size', source.sizeMm, 'positive'],
        ['rotation', source.rotationRad, 'finite'],
      );
      break;
    case 'derived': {
      const op = source.op;
      if (op.type === 'offset') {
        checks.push([op.side === 'inward' ? 'inset' : 'allowance', op.distanceMm, 'non-negative']);
      } else if (op.type === 'mirror') {
        // A glide may be negative — it slides either way along the axis — so
        // only finiteness is asked of these. A fold axis has no numbers of its
        // own: it is a reference, checked by `foldPathOf` instead.
        checks.push(['glide', op.glideMm, 'finite']);
        if (op.axis.kind === 'line') {
          checks.push(
            ['mirror axis', op.axis.origin.x, 'finite'],
            ['mirror axis', op.axis.origin.y, 'finite'],
            ['mirror angle', op.axis.angleRad, 'finite'],
          );
        }
      } else if (op.type === 'skive-band') {
        checks.push(
          ['width', op.widthMm, 'positive'],
          ['thickness left', op.thicknessLeftMm, 'positive'],
        );
      } else if (op.type === 'hole-row') {
        // The hole set's floor, for the hole set's reason. A hole with no size
        // punches nothing.
        checks.push(
          ['pitch', op.pitchMm, { atLeast: MIN_PITCH_MM }],
          ['radius', op.radiusMm, 'positive'],
        );
      } else if (op.type === 'from-edge') {
        // A distance may be below zero: past the edge, where DR2 says so.
        checks.push(
          ['radius', op.radiusMm, 'positive'],
          ['inset', op.insetMm, 'finite'],
          op.along.from === 'middle'
            ? ['position', op.along.offsetMm, 'finite']
            : ['inset', op.along.insetMm, 'finite'],
        );
      } else {
        // The editor's floor, not merely "more than zero": distribution places
        // `length / pitch` holes, and a file holding 1e-300 ran the process out
        // of memory (5.6).
        checks.push(['pitch', op.pitchMm, { atLeast: MIN_PITCH_MM }]);
        if (op.startOffsetMm !== undefined) {
          checks.push(['start offset', op.startOffsetMm, 'non-negative']);
        }
        if (op.endOffsetMm !== undefined) {
          checks.push(['end offset', op.endOffsetMm, 'non-negative']);
        }
        // A tooth that cuts nothing, or a slit longer than the pitch — which
        // runs into the next hole along a straight line — is refused, as the
        // editor refuses it (9.26).
        if (op.tooth?.kind === 'slit') {
          checks.push(
            ['tooth length', op.tooth.lengthMm, 'positive'],
            ['tooth length', op.tooth.lengthMm, { atMost: op.pitchMm }],
            ['tooth width', op.tooth.widthMm, 'positive'],
            ['tooth slant', op.tooth.slantDeg, 'finite'],
          );
        } else if (op.tooth?.kind === 'round') {
          checks.push(['tooth diameter', op.tooth.diameterMm, 'positive']);
        }
      }
      break;
    }
  }

  for (const [parameter, value, requirement] of checks) {
    const unmet = unmetRequirement(value, requirement);
    if (unmet !== null) {
      return problem('PARAMETER_INVALID', {
        ...about(feature),
        parameter,
        value,
        ...unmet,
      });
    }
  }
  return null;
}

/** What a parameter must be: a kind of number, at least a floor, or at most a ceiling. */
type Requirement =
  'finite' | 'positive' | 'non-negative' | { readonly atLeast: Mm } | { readonly atMost: Mm };

type Unmet =
  | { readonly requirement: 'finite' | 'positive' | 'non-negative' }
  | { readonly requirement: 'at-least'; readonly minimum: Mm }
  | { readonly requirement: 'at-most'; readonly maximum: Mm };

/**
 * Which requirement `value` fails, or null.
 *
 * Exact comparisons against zero on purpose: these mirror the geometry
 * layer's own guards (a pitch of `1e-12` is refused there only if it is not
 * greater than zero), and the domain must not refuse what geometry accepts.
 * A floor is the exception, and a product rule rather than a geometric one: a
 * pitch finer than the editor allows is refused here although geometry would
 * try to place its holes (5.6). It is compared within `EPS_LENGTH`, so a
 * pitch that is the floor up to float noise is not refused.
 */
function unmetRequirement(value: number, requirement: Requirement): Unmet | null {
  if (!Number.isFinite(value)) return { requirement: 'finite' };
  if (typeof requirement === 'object') {
    if ('atMost' in requirement) {
      return approxLte(value, requirement.atMost, EPS_LENGTH)
        ? null
        : { requirement: 'at-most', maximum: requirement.atMost };
    }
    return approxGte(value, requirement.atLeast, EPS_LENGTH)
      ? null
      : { requirement: 'at-least', minimum: requirement.atLeast };
  }
  if (requirement === 'positive' && !(value > 0)) return { requirement: 'positive' };
  if (requirement === 'non-negative' && value < 0) return { requirement: 'non-negative' };
  return null;
}

/**
 * The box a laid-out run occupies, turned with it.
 *
 * A label still needs a path: selection, hit-testing, bounds and fit-to-view
 * all work on one, and none of them should have to know what text is.
 */
function textBox(placed: PlacedText): Path {
  const { widthMm, ascentMm, descentMm } = placed.layout;
  const angle = placed.rotationRad;
  // The baseline's direction and the up direction, already turned.
  const along: Vec2 = { x: Math.cos(angle), y: Math.sin(angle) };
  const up: Vec2 = { x: -Math.sin(angle), y: Math.cos(angle) };

  const step = (from: Vec2, direction: Vec2, distance: number): Vec2 => ({
    x: from.x + direction.x * distance,
    y: from.y + direction.y * distance,
  });

  const bottomLeft = step(placed.origin, up, -descentMm);
  const height = ascentMm + descentMm;

  return PathOps.polyline(
    [
      bottomLeft,
      step(bottomLeft, along, widthMm),
      step(step(bottomLeft, along, widthMm), up, height),
      step(bottomLeft, up, height),
    ],
    true,
  );
}

function about(feature: Feature): { featureId: FeatureId; featureName: string } {
  return { featureId: feature.id, featureName: feature.name };
}

/**
 * The path a parametric shape evaluates to.
 *
 * Exported because it is the ground truth a transform is judged against:
 * transforming a shape through its parameters and then evaluating it must draw
 * the same curve as evaluating it and then transforming the path
 * (`geometry.md` §4.2 rule 1).
 */
export function pathForShape(shape: ParametricShape): Path {
  switch (shape.type) {
    case 'rect': {
      const path = Shapes.roundedRect(shape.origin, shape.width, shape.height, shape.radii);
      if (approxZero(shape.rotation, EPS_ANGLE)) return path;

      // About the rectangle's own centre, so turning it does not also walk it
      // across the page. A rotation is a similarity, so PathOps.transform keeps
      // the corner arcs as arcs — the corners of a turned panel are still
      // round, not elliptical (geometry.md 4.2 rule 1).
      const centre = {
        x: shape.origin.x + shape.width / 2,
        y: shape.origin.y + shape.height / 2,
      };
      return PathOps.transform(path, MatOps.fromRotationAround(centre, shape.rotation));
    }
    case 'circle':
      return Shapes.circle(shape.centre, shape.radius);
    case 'arc':
      // Open: an arc has two ends, so it is a run to mark, not an outline to
      // cut. `shapePart` files it as a marking-line for the same reason.
      return PathOps.open([arc(shape.centre, shape.radius, shape.startAngle, shape.sweepAngle)]);
  }
}

/** Every successfully resolved feature, flattened. */
export function* resolvedFeatures(
  resolved: ResolvedProject,
): Generator<Extract<ResolvedFeature, { ok: true }>> {
  for (const part of resolved.parts) {
    for (const feature of part.features) {
      if (feature.ok) yield feature;
    }
  }
}

/** Features that failed to evaluate. `diagnose` is what surfaces read. */
export function evaluationErrors(
  resolved: ResolvedProject,
): Array<Extract<ResolvedFeature, { ok: false }>> {
  const errors: Array<Extract<ResolvedFeature, { ok: false }>> = [];
  for (const part of resolved.parts) {
    for (const feature of part.features) {
      if (!feature.ok) errors.push(feature);
    }
  }
  return errors;
}

/**
 * A hole set's holes, with the iron that pricks them: its pitch, and its tooth
 * when the maker said (9.26). Carried on the holes, as a row's radius is, so a
 * mirrored set — whose op is its mirror — reads its source's iron, not its own
 * achieved spacing.
 */
function withIron(
  holes: StitchHoles,
  op: Extract<Derivation, { type: 'stitch-holes' }>,
): StitchHoles {
  return { ...holes, pitchMm: op.pitchMm, ...(op.tooth === undefined ? {} : { tooth: op.tooth }) };
}
