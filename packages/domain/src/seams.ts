import { EPS_LENGTH, approxGte, approxLte, type Mm } from '@leathercad/core';

import { evaluate, type ResolvedFeature } from './evaluate.js';
import type { FeatureId, Part, Project, Seam, SeamSide } from './feature.js';
import { measureGusset, type GussetMeasure, type GussetReading } from './gusset.js';
import { gussetSide, isFitted } from './gussetFit.js';
import {
  problem,
  problemKey,
  type Diagnostic,
  type GussetFitObstacle,
  type Problem,
} from './problems/index.js';
import { distanceInto, stretchBounds } from './seamStretch.js';
import type { StitchHole } from './stitch.js';

type HoleLine = Extract<ResolvedFeature, { ok: true }>;
interface WalkedHole {
  /** Index into the set, including holes shared with another stretch. */
  readonly ordinal: number;
  /** Distance from the first hole in this stretch, as at the sewing bench. */
  readonly distanceMm: Mm;
  readonly hole: StitchHole;
}
interface Stretch {
  readonly lengthMm: Mm;
  readonly holes: readonly WalkedHole[];
}
type Resolution =
  | { readonly ok: true; readonly a: Stretch; readonly b: Stretch }
  | { readonly ok: false; readonly problem: Problem };

// The forty-seam benchmark spent 11.14 ms walking unchanged inputs. Like
// evaluation, reuse is keyed only on immutable inputs, with no invalidation.
const indices = new WeakMap<Project, ReadonlyMap<FeatureId, ResolvedFeature>>();
const results = new WeakMap<
  Seam,
  {
    readonly a: ResolvedFeature | undefined;
    readonly b: ResolvedFeature | undefined;
    readonly result: Resolution;
  }
>();

function index(project: Project): ReadonlyMap<FeatureId, ResolvedFeature> {
  const cached = indices.get(project);
  if (cached !== undefined) return cached;
  const entries = new Map(
    evaluate(project).parts.flatMap((part) =>
      part.features.map((entry) => [entry.feature.id, entry] as const),
    ),
  );
  indices.set(project, entries);
  return entries;
}

function sameInput(a: ResolvedFeature | undefined, b: ResolvedFeature | undefined): boolean {
  return (
    a === b ||
    (a?.ok === true &&
      b?.ok === true &&
      a.feature === b.feature &&
      a.path === b.path &&
      a.holes === b.holes &&
      a.anchors === b.anchors)
  );
}

/**
 * Structural seam checks, shared by commands and the loader. Missing/failed
 * sides are deliberately outcomes: a 1.6 edit may have removed their holes.
 * Out-of-range indices refuse; an anchor swallowed by evaluation stays missing.
 */
export function seamRefusal(project: Project, seam: Seam): Problem | null {
  if (seam.a.stretch.kind === 'from' && seam.b.stretch.kind === 'from') {
    return problem('SEAM_HAS_NO_LENGTH', { seamId: seam.id });
  }
  const features = index(project);
  for (const side of [seam.a, seam.b]) {
    const feature = features.get(side.holeSetId)?.feature;
    if (feature !== undefined && feature.kind !== 'stitch-hole-set') {
      return problem('SEAM_NOT_A_HOLE_SET', { seamId: seam.id, holeSetId: side.holeSetId });
    }
    const entry = holeLine(project, side);
    if (entry === null) continue;
    if (side.stretch.kind === 'whole') {
      if (!entry.path.closed)
        return problem('SEAM_REQUIRES_CLOSED_LINE', { seamId: seam.id, holeSetId: side.holeSetId });
      continue;
    }
    const indices =
      side.stretch.kind === 'from'
        ? [side.stretch.anchor]
        : [side.stretch.fromAnchor, side.stretch.toAnchor];
    for (const anchor of indices) {
      const missing =
        typeof anchor === 'number'
          ? !Number.isSafeInteger(anchor) || anchor < 0 || anchor >= entry.anchors.length
          : entry.path.closed;
      if (missing) {
        return problem('ANCHOR_MISSING', {
          seamId: seam.id,
          featureId: feature?.id ?? side.holeSetId,
          featureName: feature?.name ?? '',
          anchor,
          available: entry.anchors.length,
        });
      }
    }
  }
  return null;
}

/** Duplicate seam ids share the feature/guide namespace; missing sides load. */
export function seamStructureProblems(project: Project): Problem[] {
  const ids = new Set([
    ...project.parts.flatMap((part) => part.features.map((f) => f.id)),
    ...(project.guides ?? []).map((guide) => guide.id),
  ]);
  const problems: Problem[] = [];
  for (const seam of project.seams ?? []) {
    if (ids.has(seam.id)) problems.push(problem('DUPLICATE_ID', { featureId: seam.id }));
    ids.add(seam.id);
    const refusal = seamRefusal(project, seam);
    if (refusal !== null) problems.push(refusal);
  }
  return problems;
}

/** A source edit must not create seam metadata that the loader would refuse. */
export function seamChangeRefusal(before: Project, after: Project): Problem | null {
  if ((before.seams?.length ?? 0) === 0) return null;
  const existing = new Set(seamStructureProblems(before).map(problemKey));
  return seamStructureProblems(after).find((entry) => !existing.has(problemKey(entry))) ?? null;
}

function holeLine(project: Project, side: SeamSide): HoleLine | null {
  const entry = index(project).get(side.holeSetId);
  return entry?.ok === true && entry.feature.kind === 'stitch-hole-set' && entry.holes !== undefined
    ? entry
    : null;
}

/**
 * Walk declared stretches only; never infer seams from nearby geometry. The
 * same anchor twice walks a closed loop once. Open lines cannot wrap, and a
 * length-following side that overruns its line reports rather than clamps.
 */
export function resolveSeam(project: Project, seam: Seam): Resolution {
  const a = index(project).get(seam.a.holeSetId);
  const b = index(project).get(seam.b.holeSetId);
  const cached = results.get(seam);
  if (cached !== undefined && sameInput(a, cached.a) && sameInput(b, cached.b))
    return cached.result;
  const result = resolve(project, seam);
  results.set(seam, { a, b, result });
  return result;
}

function resolve(project: Project, seam: Seam): Resolution {
  const refusal = seamRefusal(project, seam);
  if (refusal !== null) return { ok: false, problem: refusal };
  const a = holeLine(project, seam.a);
  const b = holeLine(project, seam.b);
  if (a === null || b === null)
    return {
      ok: false,
      problem: problem('SEAM_SIDE_MISSING', {
        seamId: seam.id,
        holeSetId: a === null ? seam.a.holeSetId : seam.b.holeSetId,
      }),
    };
  const fixed = seam.a.stretch.kind !== 'from' ? walk(seam, seam.a, a) : walk(seam, seam.b, b);
  if ('code' in fixed) return { ok: false, problem: fixed };
  const other =
    seam.a.stretch.kind === 'from'
      ? walk(seam, seam.a, a, fixed.lengthMm)
      : walk(seam, seam.b, b, fixed.lengthMm);
  if ('code' in other) return { ok: false, problem: other };
  return seam.a.stretch.kind !== 'from'
    ? { ok: true, a: fixed, b: other }
    : { ok: true, a: other, b: fixed };
}

function walk(seam: Seam, side: SeamSide, entry: HoleLine, otherLength?: Mm): Stretch | Problem {
  const bounds = stretchBounds(entry, side.stretch, otherLength);
  if ('missing' in bounds) {
    return problem('ANCHOR_MISSING', {
      seamId: seam.id,
      featureId: entry.feature.id,
      featureName: entry.feature.name,
      anchor: bounds.missing,
      available: entry.anchors.length,
    });
  }
  const { lengthMm, availableMm } = bounds;
  if (!approxGte(lengthMm, 0, EPS_LENGTH) || !approxLte(lengthMm, availableMm, EPS_LENGTH))
    return problem('SEAM_RUNS_OFF_THE_LINE', {
      seamId: seam.id,
      holeSetId: side.holeSetId,
      lengthMm,
      availableMm,
    });
  const holes = (entry.holes?.holes ?? [])
    .map((hole, ordinal) => ({
      ordinal,
      distanceMm: distanceInto(bounds, entry.path.closed, hole.alongMm),
      hole,
    }))
    .filter(
      (hole) =>
        approxGte(hole.distanceMm, 0, EPS_LENGTH) &&
        approxLte(hole.distanceMm, lengthMm, EPS_LENGTH),
    )
    .sort((a, b) => a.distanceMm - b.distanceMm);
  const first = holes[0]?.distanceMm ?? 0;
  return {
    lengthMm,
    holes: holes.map((hole) => ({ ...hole, distanceMm: hole.distanceMm - first })),
  };
}

/**
 * How long a seam's gusset must be, and is (9.1c): what Properties shows beside
 * the seam. A reading only, stored nowhere. Null when the seam names no gusset.
 */
export function gussetReading(project: Project, seam: Seam): GussetReading | null {
  const measured = measuredIn(project, seam);
  if (measured === null) return null;
  if (!('why' in measured)) return measured.reading;
  return { ...measured, why: fitFailure(project, seam) ?? measured.why };
}

/**
 * Why a gusset could not be fitted to this seam, or null. Its stitching follows
 * the outline that failed, so on its own it reads as missing, which it is not.
 */
function fitFailure(project: Project, seam: Seam): GussetFitObstacle | null {
  if (!isFitted(seam)) return null;
  const own = gussetSide(seam).holeSetId;
  const part = project.parts.find((each) => each.features.some((f) => f.id === own));
  for (const { id } of part?.features ?? []) {
    const entry = index(project).get(id);
    if (entry?.ok === false && entry.problem.code === 'GUSSET_NOT_FITTED') {
      return entry.problem.facts.why;
    }
  }
  return null;
}

function measuredIn(project: Project, seam: Seam): ReturnType<typeof measureGusset> {
  return measureGusset(project, seam, (id) => {
    const entry = index(project).get(id);
    return entry?.ok === true ? entry : undefined;
  });
}

/** A gusset measured edge to edge, or null where the two lines are walked alike. */
function stripRoundPanel(project: Project, seam: Seam): GussetMeasure | null {
  const joint = seam.gusset?.joint;
  if (joint === undefined || joint === 'turned') return null;
  const measured = measuredIn(project, seam);
  return measured === null || 'why' in measured ? null : measured;
}

const diagnosticResults = new WeakMap<
  Seam,
  {
    readonly verdict: Verdict;
    readonly a: Part | undefined;
    readonly b: Part | undefined;
    readonly result: readonly Diagnostic[];
  }
>();

/** Seam outcomes join the single Problems list, including orphaned seams. */
export function seamDiagnostics(project: Project): Diagnostic[] {
  return (project.seams ?? []).flatMap((seam) => {
    const verdict = seamVerdict(project, seam);
    if (verdict.ok && verdict.severity === 'info') return [];
    const a = project.parts.find((p) => p.features.some((f) => f.id === seam.a.holeSetId));
    const b = project.parts.find((p) => p.features.some((f) => f.id === seam.b.holeSetId));
    const cached = diagnosticResults.get(seam);
    if (
      cached !== undefined &&
      cached.verdict === verdict &&
      cached.a?.id === a?.id &&
      cached.a?.name === a?.name &&
      cached.b?.id === b?.id &&
      cached.b?.name === b?.name
    )
      return cached.result;

    const facts = (side: SeamSide, count: number, lengthMm: Mm) => {
      const owner = project.parts.find((p) => p.features.some((f) => f.id === side.holeSetId));
      return {
        ...side,
        partId: owner?.id ?? project.id,
        partName: owner?.name ?? '',
        count,
        lengthMm,
      };
    };
    const issue = !verdict.ok
      ? verdict.problem
      : problem(
          verdict.countA === verdict.countB ? 'SEAM_HOLES_DRIFT' : 'SEAM_HOLE_COUNT_MISMATCH',
          {
            seamId: seam.id,
            a: facts(seam.a, verdict.countA, verdict.lengthA),
            b: facts(seam.b, verdict.countB, verdict.lengthB),
            driftMm: verdict.driftMm,
            worstPair: verdict.worstPair,
          },
        );
    const part = a ?? b;
    const firstSideSurvives = part?.features.some((f) => f.id === seam.a.holeSetId) === true;
    const result: Diagnostic[] = [
      {
        problem: issue,
        severity: verdict.ok ? verdict.severity : 'error',
        partId: part?.id ?? project.id,
        ...(part === undefined
          ? {}
          : {
              featureId: firstSideSurvives ? seam.a.holeSetId : seam.b.holeSetId,
            }),
        related: [firstSideSurvives ? seam.b.holeSetId : seam.a.holeSetId],
      },
    ];
    diagnosticResults.set(seam, { verdict, a, b, result });
    return result;
  });
}

function sameHoles(a: Stretch, b: Stretch): boolean {
  const ordinals = new Set(a.holes.map((hole) => hole.ordinal));
  return ordinals.size === b.holes.length && b.holes.every((hole) => ordinals.has(hole.ordinal));
}

/** D4: maximum paired travel difference, in millimetres. */
export const SEAM_DRIFT_LIMIT_MM = 0.5;
type Verdict =
  | Extract<Resolution, { ok: false }>
  | {
      readonly ok: true;
      readonly countA: number;
      readonly countB: number;
      readonly lengthA: Mm;
      readonly lengthB: Mm;
      /** One-based paired hole, or null when there are no pairs. */
      readonly worstPair: number | null;
      readonly driftMm: Mm;
      readonly severity: 'info' | 'warning' | 'error';
    };
const verdicts = new WeakMap<Resolution, { readonly setOutMm: Mm; readonly verdict: Verdict }>();

/** Pair by sewing order, measuring from the first hole on each stretch. */
export function seamVerdict(project: Project, seam: Seam): Verdict {
  const resolved = resolveSeam(project, seam);
  if (!resolved.ok) return resolved;
  const strip = stripRoundPanel(project, seam);
  const setOutMm = strip?.setOutMm ?? 0;
  const cached = verdicts.get(resolved);
  if (cached !== undefined && Object.is(cached.setOutMm, setOutMm)) return cached.verdict;
  const { a, b } = resolved;
  if (seam.a.holeSetId === seam.b.holeSetId && sameHoles(a, b)) {
    // Walked, so stretch choices can measure a run against itself, but pairing
    // holes with themselves sews nothing (QA5). A fold joins two other runs.
    const joined: Verdict = {
      ok: false,
      problem: problem('SEAM_JOINS_ITSELF', { seamId: seam.id, holeSetId: seam.a.holeSetId }),
    };
    verdicts.set(resolved, { setOutMm, verdict: joined });
    return joined;
  }
  if (a.holes.length === 0 && b.holes.length === 0) {
    // As many on each side, and nothing sewn: "0 = 0" once read as a match.
    const empty: Verdict = {
      ok: false,
      problem: problem('SEAM_PAIRS_NO_HOLES', { seamId: seam.id }),
    };
    verdicts.set(resolved, { setOutMm, verdict: empty });
    return empty;
  }
  // Round a bend a gusset set outside the panel has further to go between the
  // same two holes, so where a panel's hole is met on it is read on the gusset.
  const travelled = (side: 'a' | 'b', { holes }: Stretch, i: number): Mm => {
    const { distanceMm, hole } = holes[i]!;
    if (strip === null || seam.gusset?.side === side) return distanceMm;
    return distanceMm + strip.aheadAt(hole.alongMm) - strip.aheadAt(holes[0]!.hole.alongMm);
  };
  let driftMm = 0;
  let worstPair: number | null = a.holes.length > 0 && b.holes.length > 0 ? 1 : null;
  for (let i = 0; i < Math.min(a.holes.length, b.holes.length); i++) {
    const drift = Math.abs(travelled('a', a, i) - travelled('b', b, i));
    if (!approxLte(drift, driftMm, EPS_LENGTH)) {
      worstPair = i + 1;
    }
    driftMm = Math.max(driftMm, drift);
  }
  const verdict: Verdict = {
    ok: true,
    countA: a.holes.length,
    countB: b.holes.length,
    lengthA: a.lengthMm,
    lengthB: b.lengthMm,
    driftMm,
    worstPair,
    severity:
      a.holes.length !== b.holes.length
        ? 'error'
        : approxLte(driftMm, SEAM_DRIFT_LIMIT_MM, EPS_LENGTH)
          ? 'info'
          : 'warning',
  };
  verdicts.set(resolved, { setOutMm, verdict });
  return verdict;
}
