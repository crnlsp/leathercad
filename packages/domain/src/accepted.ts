import { RESOURCE_LIMITS, checkResourceLimit } from '@leathercad/core';

import { asCause } from './cause.js';
import {
  findFeature,
  type AcceptedWarning,
  type Cause,
  type FeatureId,
  type Part,
  type Project,
  type Seam,
  type SeamGusset,
} from './feature.js';
import { isOpened, outlineOpenedAt, type OpenedOutline } from './foldOpening.js';
import { referencesOf } from './graph.js';
import { fitsIn, followedBy, type GussetInUse } from './gussetFit.js';
import { foldRings, hardwareWidths, type FoldRings, type HardwareWidths } from './hardware.js';
import { problemKey, subjectOf, type Diagnostic, type Problem } from './problems/index.js';
import { causeComparison, type CauseFeature } from './sameCause.js';

/**
 * Accepting a warning (9.16): the maker has weighed it, and it stays quiet
 * until what it was found from changes.
 *
 * The key alone is not enough (Smart Features W4, SF-H6): a pocket asked to
 * hold a passport instead of a card keeps its key. So an acceptance stores the
 * warning's cause beside its key, and a warning is accepted only while both
 * still match:
 *
 * - **DR8** (a pocket): the requirement, ease included. Not the measured width
 *   or depth — reshaping the pocket is the maker's answer to the warning, not
 *   a new one.
 * - **DR7** (a seam): each side's hole set, its iron's pitch and its stretch,
 *   and what is said of a gusset that stands edge to edge.
 * - **What a punched hole hits** (9.23a): the stored source of the hole and of
 *   what it hits, and of all that these are read from. Not the piece's cut
 *   outlines, unless one of the two follows them: a rivet over drawn stitching
 *   is no nearer it for the piece being wider. Where only its cap hits, how
 *   wide that is as well (9.23b), and so for a cap over an edge.
 * - **DR11** (a strap and its ring, 9.39): how wide the ring is inside, what
 *   anything else is found from, and any other fold its crease goes on in. Not
 *   its name, nor how thick its wire is.
 * - **Anything else**: the stored source of the feature it names, of the
 *   piece's cut outlines, and of all that these are read from.
 *
 * *Read from* goes across pieces and through what moves an outline: a mirrored
 * piece's original, the leather and the nesting behind a fold's allowance
 * (9.1b), the seam and the panel behind a gusset's fit (9.1c). Never a measured
 * fact (invariant 4: nothing computed is stored), and never a name, so a rename
 * is not a new problem.
 *
 * Stored values are kept as they are, and `sameCause` leaves out where each
 * piece sits: moving one keeps an acceptance, while a changed inset or a
 * reshaped outline brings it back.
 *
 * All of it is asked again on every edit, for every warning accepted, and those
 * of one piece read the same outline. So a source is copied once while it
 * stands (`asCause`), the fits are found once, and an outline is compared once
 * with each form it was accepted in.
 *
 * What is stored has grown since 1.8. An acceptance in an older file still
 * holds where nothing it left out is read — no other piece, no allowance, no
 * fit, no fold mirrored about; elsewhere its warning is said once more.
 */

/** What to store to accept `diagnostic` in `project`. Only a warning can be accepted. */
export function acceptance(project: Project, diagnostic: Diagnostic): AcceptedWarning {
  if (diagnostic.severity !== 'warning') {
    throw new RangeError(`only a warning can be accepted, not ${diagnostic.severity}`);
  }
  return {
    problemKey: problemKey(diagnostic.problem),
    cause: causeOf(read(project), diagnostic),
  };
}

/**
 * The project's acceptances with the one of `warning` added, in place of a
 * stale one of the same problem. `diagnostics` are the project's.
 *
 * They are bounded, well under what its file may hold, because every one of a
 * piece drawn as a path holds its outline again. Where one more would cross
 * that, those that mark nothing now go, and what an older version wrote is
 * written as now; past it still, a `ResourceLimitError`, and nothing is stored.
 */
export function withAccepted(
  project: Project,
  diagnostics: readonly Diagnostic[],
  warning: Diagnostic,
): readonly AcceptedWarning[] {
  const added = acceptance(project, warning);
  const others = (project.acceptedWarnings ?? []).filter((e) => e.problemKey !== added.problemKey);
  const all = [...others, added];
  if (sizeOf(all) <= RESOURCE_LIMITS.acceptedSize) return all;

  const marking = new Set(
    diagnostics.filter((d) => d.accepted === true).map((d) => problemKey(d.problem)),
  );
  const fewer = [...others.filter((entry) => marking.has(entry.problemKey)), added];
  const written = condensed({ ...project, acceptedWarnings: fewer }).acceptedWarnings;
  checkResourceLimit('acceptedSize', sizeOf(written));
  return written;
}

/**
 * A project, or the JSON of one, with its acceptances written as now: 1.7 and
 * 1.8 stored each outline in them as objects, which can be more than a file is
 * opened with. The same acceptances, and still matched.
 */
export function condensed<P extends { readonly acceptedWarnings?: unknown }>(project: P): P {
  const { acceptedWarnings } = project;
  if (acceptedWarnings === undefined) return project;
  return { ...project, acceptedWarnings: asCause(acceptedWarnings) };
}

/** How much of a file these take, as `RESOURCE_LIMITS.acceptedSize` counts it. */
function sizeOf(value: unknown): number {
  if (typeof value === 'string') return 64 + value.length;
  if (typeof value !== 'object' || value === null) return 64;
  return Object.values(value).reduce((total: number, inner) => total + sizeOf(inner), 64);
}

/** `diagnostics`, each warning whose stored acceptance still matches marked `accepted`. */
export function markAccepted(
  project: Project,
  diagnostics: readonly Diagnostic[],
): readonly Diagnostic[] {
  const stored = project.acceptedWarnings ?? [];
  if (stored.length === 0) return diagnostics;
  const from = read(project);
  const sameCause = causeComparison();
  return diagnostics.map((d) => {
    if (d.severity !== 'warning') return d;
    const key = problemKey(d.problem);
    const entries = stored.filter((entry) => entry.problemKey === key);
    if (entries.length === 0) return d;
    const cause = causeOf(from, d);
    return entries.some((entry) => sameCause(asCause(entry.cause), cause))
      ? { ...d, accepted: true }
      : d;
  });
}

/** What causes are read from: a project, and each gusset fitted in it. */
interface Read {
  readonly project: Project;
  readonly fits: ReadonlyMap<FeatureId, GussetInUse>;
  readonly widthOf: HardwareWidths;
  readonly ringOf: FoldRings;
}

const read = (project: Project): Read => ({
  project,
  fits: fitsIn(project),
  widthOf: hardwareWidths(project),
  ringOf: foldRings(project),
});

/** What of the hardware itself a warning was found by, if anything. */
type FoundBy = 'hole' | 'cap' | 'ring';

function causeOf(from: Read, { problem: p, related }: Diagnostic): Cause {
  const { project } = from;
  switch (p.code) {
    case 'POCKET_TOO_NARROW':
    case 'POCKET_TOO_SHALLOW':
    case 'POCKET_NOT_MEASURABLE': {
      const found = findFeature(project, p.facts.featureId)?.feature;
      return found?.kind === 'stitch-line' ? asCause(found.holds) : null;
    }
    case 'SEAM_HOLES_DRIFT': {
      const seam = project.seams?.find((s) => s.id === p.facts.seamId);
      if (seam === undefined) return null;
      const sides = [seam.a, seam.b].map((side) => {
        const pitchMm = pitchOf(project, side.holeSetId);
        return { holeSetId: side.holeSetId, pitchMm, stretch: asCause(side.stretch) };
      });
      // A gusset that stands edge to edge pairs its holes with the panel's round
      // each bend by how it stands and how thick it is (9.1c).
      const { gusset } = seam;
      if (gusset?.joint === undefined || gusset.joint === 'turned') return sides;
      return [...sides, gussetCause(project, seam, gusset)];
    }
    case 'HARDWARE_OVER_STITCHING':
      return featuresBehind(from, [p.facts.featureId, p.facts.stitchingId], p.facts.by);
    case 'HARDWARE_ON_FOLD':
      return featuresBehind(from, [p.facts.featureId, p.facts.foldId], p.facts.by);
    case 'HARDWARE_HOLES_MEET':
      return featuresBehind(from, [p.facts.featureId, p.facts.otherId], p.facts.by);
    case 'HARDWARE_OVERHANGS':
      return inputsOf(from, p, 'cap');
    case 'STRAP_TOO_WIDE':
      return inputsOf(from, p, 'ring', related);
    default:
      return inputsOf(from, p);
  }
}

/** The pitch a hole set is punched at: a mirrored one's is its original's. */
function pitchOf(project: Project, holeSetId: FeatureId): Cause {
  for (const id of followedBy(project, holeSetId)) {
    const source = findFeature(project, id)?.feature.source;
    if (source?.kind === 'derived' && source.op.type === 'stitch-holes') return source.op.pitchMm;
  }
  return null;
}

/** What was said of a seam's gusset, and how thick it is. */
function gussetCause(project: Project, seam: Seam, gusset: SeamGusset): Cause {
  const { holeSetId } = gusset.side === 'a' ? seam.a : seam.b;
  const mm = findFeature(project, holeSetId)?.part.leatherThicknessMm;
  return [asCause(gusset.side), asCause(gusset.joint), asCause(gusset.fit), asCause(mm)];
}

/**
 * What a problem was found from: its subject and what that follows, the
 * piece's cut outlines, then what `also` had a part in it.
 */
function inputsOf(from: Read, p: Problem, by?: FoundBy, also: readonly FeatureId[] = []): Cause {
  const { project } = from;
  const { featureId, partId } = subjectOf(p);
  const owner =
    featureId === undefined
      ? project.parts.find((part) => part.id === partId)
      : findFeature(project, featureId)?.part;
  if (owner === undefined) return null;
  const subject = featureId === undefined ? [] : followedBy(project, featureId);
  const cut = owner.features.filter((f) => f.kind === 'cut-contour').map((f) => f.id);
  return featuresBehind(from, [...subject, ...cut, ...also], by);
}

/**
 * These features and everything their geometry is read from, on whatever piece
 * it is: what each follows or is mirrored about, and what an allowance or a fit
 * is read from where one moves them. The first is on the piece the warning is
 * about; a feature on another names it, since `sameCause` lets each lie where
 * it likes. By the `cap`, how wide the hardware of each hole is counts too: only
 * where a cap is what hits, so another width does not bring back what the hole
 * does. By the `ring`, how wide inside the one the first, a fold, goes round is.
 */
function featuresBehind(
  { project, fits, widthOf, ringOf }: Read,
  first: readonly FeatureId[],
  by?: FoundBy,
): Cause {
  const home = findFeature(project, first[0] ?? '')?.part.id;
  const found: CauseFeature[] = [];
  // A set is walked in the order it was added to, additions made on the way included.
  const wanted = new Set(first);
  for (const id of wanted) {
    const owner = findFeature(project, id);
    if (owner === null) continue;
    const { feature, part } = owner;
    for (const followed of referencesOf(feature)) wanted.add(followed);
    // A crease is moved with the outline it opens, or stays where that cannot be opened.
    const opened = feature.kind === 'fold-line' ? outlineOpenedAt(project, id) : null;
    if (opened !== null) wanted.add(opened.outline.id);
    const fit = fits.get(id);
    if (fit !== undefined) for (const measured of fitReads(fit)) wanted.add(measured);
    const widthMm = by === 'cap' ? widthOf(feature) : undefined;
    const insideMm = by === 'ring' && id === first[0] ? ringOf(feature)?.insideMm : undefined;
    found.push({
      id,
      kind: feature.kind,
      source: asCause(feature.source),
      ...(part.id === home ? {} : { piece: part.id }),
      ...(isOpened(feature) ? { allowance: allowanceCause(project, part, feature) } : {}),
      ...(fit === undefined ? {} : { fit: fitCause(fit) }),
      ...(widthMm === undefined ? {} : { widthMm }),
      ...(insideMm === undefined ? {} : { insideMm }),
    });
  }
  return found;
}

/** What an opened outline's allowance is read from, besides where the fold is. */
function allowanceCause(project: Project, part: Part, { foldAllowance }: OpenedOutline): Cause {
  const fold = findFeature(project, foldAllowance.foldId)?.feature;
  const nesting = fold?.kind === 'fold-line' ? fold.nesting : undefined;
  const other = project.parts.find((each) => each.id === nesting?.otherPartId);
  return [
    asCause(foldAllowance.side),
    asCause(nesting),
    asCause(part.leatherThicknessMm),
    asCause(other?.leatherThicknessMm),
  ];
}

/** The features a fit is measured on: both sides' stitching, and the panel's edge for its margin. */
function fitReads({ project, seam }: GussetInUse): readonly FeatureId[] {
  const panel = findFeature(project, (seam.gusset.side === 'a' ? seam.b : seam.a).holeSetId)?.part;
  const edges = panel?.features.filter((f) => f.kind === 'cut-contour' && f.role === 'outer') ?? [];
  return [seam.a.holeSetId, seam.b.holeSetId, ...edges.map((f) => f.id)];
}

const fitCause = ({ project, seam }: GussetInUse): Cause => [
  gussetCause(project, seam, seam.gusset),
  asCause(seam.a.stretch),
  asCause(seam.b.stretch),
];
