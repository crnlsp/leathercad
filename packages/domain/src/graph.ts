import type { CutContour, Feature, FeatureId, Part, PartId, Project, Seam } from './feature.js';
import { problem, problemKey, type CompatibilityRule, type Problem } from './problems/index.js';
import { seamChangeRefusal } from './seams.js';

/**
 * The reference graph: which feature depends on which, and what may depend on
 * what.
 *
 * Today every edge is a **derivation** — a stitch line built from an outline,
 * holes built from a stitch line. Slice 4.10 adds **references** (the ends of a
 * measurement) to the same functions. Whatever the kind, the invariants are
 * the same, and they are structural: commands refuse to break them, and the
 * loader refuses files that do (docs/domain-model.md §8.2, S1–S4).
 *
 * Derivation rules read parameters. Existing seam references are also checked
 * through their shared validator before a source edit, so it cannot create
 * metadata the loader would refuse. Failed seam sides remain outcomes.
 *
 * Refusals are **problems**, not sentences: the words are the message
 * catalogue's (`problems/messages.ts`), which this module cannot import.
 */

/**
 * Everything a feature points at, of either kind.
 *
 * Two edge kinds share these functions, as the module comment promised:
 *
 * - **derives** — the target's geometry is built from the source;
 * - **references** — the target points at the source's geometry without being
 *   built from it. A mirror folded about a fold line is the first of these,
 *   built in 4.8b; measurement ends join it in 4.10, and an outline opened at
 *   a fold by its allowance in 9.1b.
 *
 * S2 and S3 make no distinction between them: every edge must resolve, and the
 * graph must be acyclic **across both**. Reading them from one function is what
 * keeps that true without each caller remembering the second kind exists.
 */
export function referencesOf(feature: Feature): FeatureId[] {
  if (feature.kind === 'text-label') return [];

  // A measurement is the second **references** user: it names two places it
  // reads and is built from neither. Both are ordinary edges, so S2, S3 and
  // `dependentsOf` cover them without knowing what a dimension is.
  if (feature.source.kind === 'measurement') {
    return [feature.source.a.featureId, feature.source.b.featureId];
  }

  const opened =
    feature.kind === 'cut-contour' && feature.foldAllowance !== undefined
      ? [feature.foldAllowance.foldId]
      : [];
  if (feature.source.kind !== 'derived') return opened;

  const op = feature.source.op;
  return op.type === 'mirror' && op.axis.kind === 'fold'
    ? [feature.source.sourceId, op.axis.foldId, ...opened]
    : [feature.source.sourceId, ...opened];
}

/** Seams are terminal references, with no geometry to freeze (9.6a). */
export function seamsDependingOn(project: Project, ids: Iterable<FeatureId>): readonly Seam[] {
  const gone = new Set(ids);
  return (project.seams ?? []).filter(
    (seam) => gone.has(seam.a.holeSetId) || gone.has(seam.b.holeSetId),
  );
}

/**
 * Everything that transitively depends on `ids`, in document order — not
 * counting `ids` themselves.
 *
 * Deleting the outline and its stitch line together makes only the holes
 * collateral. A dialog asking about something the user named is noise.
 */
export function dependentsOf(project: Project, ids: Iterable<FeatureId>): FeatureId[] {
  const requested = new Set(ids);
  const reached = new Set(requested);
  const all = allFeatures(project);

  let grew = true;
  while (grew) {
    grew = false;
    for (const feature of all) {
      if (reached.has(feature.id)) continue;
      // Either kind of edge makes this a dependent: a counterpart folded about
      // a fold depends on that fold as surely as on what it mirrors, and
      // deleting the fold has to show it.
      if (referencesOf(feature).some((id) => reached.has(id))) {
        reached.add(feature.id);
        grew = true;
      }
    }
  }

  const out: FeatureId[] = [];
  for (const feature of all) {
    if (reached.has(feature.id) && !requested.has(feature.id) && !out.includes(feature.id)) {
      out.push(feature.id);
    }
  }
  return out;
}

/**
 * Why this derived feature is not allowed as it stands, or `null`.
 *
 * Takes the feature itself rather than an id, so a command can ask about one
 * it is about to add. The order of the checks is the order a user can act on:
 * a missing source first, then a loop, then the compatibility table.
 */
export function derivationRefusal(project: Project, feature: Feature): Problem | null {
  if (feature.source.kind !== 'derived') return null;

  const about = { featureId: feature.id, featureName: feature.name };
  const byId = indexById(project);
  const source = byId.get(feature.source.sourceId);
  if (source === undefined) return problem('SOURCE_MISSING', about);
  if (source.id === feature.id) return problem('FOLLOWS_ITSELF', about);

  if (wouldLoop(byId, feature.id, source.id)) {
    return problem('WOULD_LOOP', { ...about, sourceId: source.id, sourceName: source.name });
  }

  const rule = compatibilityRefusal(byId, feature, source);
  if (rule !== null) return problem('DERIVATION_INCOMPATIBLE', { ...about, rule });
  return (project.seams?.length ?? 0) === 0
    ? null
    : seamChangeRefusal(project, replaceFeature(project, feature));
}

/**
 * Why pointing `featureId` at `sourceId` would not be allowed, or `null`.
 *
 * Checks the feature, and then the whole project as it would be afterwards.
 * Re-pointing one feature can break another further down — a seam allowance
 * needs the stitch line it follows to stay closed — and a query that said yes
 * to that would leave the loader, not the command, to notice.
 */
export function followRefusal(
  project: Project,
  featureId: FeatureId,
  sourceId: FeatureId,
): Problem | null {
  const feature = indexById(project).get(featureId);
  if (feature === undefined) return problem('FEATURE_MISSING', { featureId });
  // Narrowing the feature, not just its source: a label's source is text, so
  // it can never be re-pointed, and saying so here is what lets the candidate
  // below be built at all.
  // A measurement is narrowed out for the same reason: its source is a pair of
  // references, so there is no single thing to re-point it at.
  if (
    feature.kind === 'text-label' ||
    feature.kind === 'measurement' ||
    feature.source.kind !== 'derived'
  ) {
    return problem('NOT_DERIVED', { featureId: feature.id, featureName: feature.name });
  }

  const candidate: Feature = { ...feature, source: { ...feature.source, sourceId } };
  const direct = derivationRefusal(project, candidate);
  if (direct !== null) return direct;

  const home = project.parts.find((part) => part.features.some((f) => f.id === featureId));
  const reach = home === undefined ? null : crossPartRefusal(project, home.id, candidate);
  if (reach !== null) return reach;

  const before = new Set(graphProblems(project).map(problemKey));
  const after = graphProblems(replaceFeature(project, candidate));
  return after.find((p) => !before.has(problemKey(p))) ?? null;
}

/**
 * Every violation of S1–S4 in a project, each about one feature.
 *
 * What the loader refuses. A sound project returns an empty list, and a
 * project the commands built is always sound.
 */
export function graphProblems(project: Project): Problem[] {
  const problems: Problem[] = [];
  const all = allFeatures(project);

  const seen = new Set<FeatureId>();
  const reported = new Set<FeatureId>();
  for (const feature of all) {
    if (seen.has(feature.id) && !reported.has(feature.id)) {
      reported.add(feature.id);
      problems.push(problem('DUPLICATE_ID', { featureId: feature.id }));
    }
    seen.add(feature.id);
  }

  const byId = indexById(project);
  const looped = featuresOnCycles(byId);
  for (const feature of all) {
    // S2 over a measurement's **references**: a dimension to a feature that is
    // not there measures nothing, and everything past the loader assumes the
    // graph is sound.
    if (feature.source.kind === 'measurement') {
      const about = { featureId: feature.id, featureName: feature.name };
      const missing = referencesOf(feature).find((id) => !byId.has(id));
      if (missing !== undefined) problems.push(problem('MEASURE_REF_MISSING', about));
      else if (looped.has(feature.id)) problems.push(problem('CYCLE', about));
      continue;
    }

    const about = { featureId: feature.id, featureName: feature.name };

    if (feature.kind === 'cut-contour' && feature.foldAllowance !== undefined) {
      // S2 and S4 over an outline opened at a fold (9.1b).
      const { foldId } = feature.foldAllowance;
      if (!byId.has(foldId)) {
        problems.push(problem('SOURCE_MISSING', about));
        continue;
      }
      const rule = foldAllowanceRule(project, feature, foldId);
      if (rule !== null) {
        problems.push(problem('DERIVATION_INCOMPATIBLE', { ...about, rule }));
        continue;
      }
    }

    if (feature.source.kind !== 'derived') {
      // A drawn outline is on a loop only through its fold.
      if (looped.has(feature.id)) problems.push(problem('CYCLE', about));
      continue;
    }

    const source = byId.get(feature.source.sourceId);
    if (source === undefined) {
      problems.push(problem('SOURCE_MISSING', about));
      continue;
    }

    // S2 over the **references** edge: a mirror folded about a fold that is
    // not there mirrors about nothing. As structural as a missing source, and
    // refused by the loader for the same reason — everything past this point
    // assumes the graph is sound.
    const op = feature.source.op;
    if (op.type === 'mirror' && op.axis.kind === 'fold' && !byId.has(op.axis.foldId)) {
      problems.push(problem('MIRROR_FOLD_MISSING', { ...about, foldId: op.axis.foldId }));
      continue;
    }

    if (looped.has(feature.id)) {
      problems.push(problem('CYCLE', about));
      continue;
    }

    const rule = compatibilityRefusal(byId, feature, source);
    if (rule !== null) problems.push(problem('DERIVATION_INCOMPATIBLE', { ...about, rule }));
  }

  return problems;
}

/**
 * The derivation compatibility table — docs/domain-model.md §4.2.
 *
 * The only derivations a command creates and the loader accepts. Returns the
 * row that refused, or `null`. The mirror row arrives with its op, in slice 4.8.
 */
function compatibilityRefusal(
  byId: ReadonlyMap<FeatureId, Feature>,
  target: Feature,
  source: Feature,
): CompatibilityRule | null {
  if (target.source.kind !== 'derived') return null;
  const op = target.source.op;

  switch (op.type) {
    case 'mirror':
      // A counterpart is the same thing, reflected. A mirror that changed the
      // kind would not be a mirror, it would be a different feature wearing
      // the name — and a cut contour that changed role would turn an outline
      // into a hole in the leather.
      if (target.kind !== source.kind) return 'mirror-keeps-kind';
      if (
        target.kind === 'cut-contour' &&
        source.kind === 'cut-contour' &&
        target.role !== source.role
      ) {
        return 'mirror-keeps-role';
      }
      return null;

    case 'stitch-holes':
      if (target.kind !== 'stitch-hole-set') return 'holes-need-hole-set';
      if (source.kind !== 'stitch-line') return 'holes-need-stitch-line';
      return null;

    case 'hole-row':
      // Along a line the maker drew to put it on (4.14). Not a stitch line,
      // whose holes are a hole set; not an outline or a fold, where holes
      // along the line itself would be cut through the edge or the crease.
      if (target.kind !== 'hole-row') return 'row-needs-hole-row';
      if (source.kind !== 'marking-line') return 'row-needs-marking-line';
      return null;

    case 'skive-band':
      // A band thinned along an edge of the leather (9.21): an outline or a
      // cut-out's, as a stitch line follows. Marked, never cut.
      if (target.kind !== 'marking-line' || target.purpose !== 'skive') {
        return 'skive-needs-skive-marking';
      }
      if (source.kind !== 'cut-contour') return 'skive-needs-outline';
      return null;

    case 'from-edge':
      // One hole, in from an edge of the leather (9.24a): an outline's or a
      // cut-out's. Not a stitch line's, which is no edge.
      if (target.kind !== 'hardware-hole') return 'place-needs-hardware-hole';
      if (source.kind !== 'cut-contour') return 'place-needs-outline';
      return null;

    case 'offset':
      if (op.side === 'inward') {
        if (target.kind !== 'stitch-line') return 'inset-needs-stitch-line';
        if (source.kind !== 'cut-contour') return 'inset-needs-outline';
        return null;
      }

      // Outward: seam allowance, an outline derived from its stitch line.
      if (target.kind !== 'cut-contour') return 'allowance-needs-outline';
      if (source.kind !== 'stitch-line') return 'allowance-needs-stitch-line';
      if (target.role !== 'outer') return 'allowance-needs-outer';
      if (op.run.kind !== 'whole') return 'allowance-needs-whole-run';
      if (!declaresClosed(byId, source, new Set())) return 'allowance-needs-closed-line';
      return null;
  }
}

/**
 * The *fold allowance* row of the table (9.1b), or `null`: a drawn outer
 * contour, opened at a fold line of its own part. Not at a fold of another
 * part, which lies wherever that piece sits on the board; not on a mirrored
 * outline, which is already as long as the one it follows; and not at a
 * mirrored fold, which its own original places and the allowance would too.
 */
export function foldAllowanceRule(
  project: Project,
  outline: CutContour,
  foldId: FeatureId,
): CompatibilityRule | null {
  if (outline.role !== 'outer') return 'fold-allowance-needs-outer';
  if (outline.source.kind === 'derived') return 'fold-allowance-needs-drawn-outline';
  const own = project.parts.find((part) => part.features.some((f) => f.id === outline.id));
  const fold = own?.features.find((f) => f.id === foldId);
  if (fold === undefined) return 'fold-allowance-needs-own-fold';
  if (fold.kind !== 'fold-line') return 'fold-allowance-needs-fold';
  return fold.source.kind === 'derived' ? 'fold-allowance-needs-drawn-fold' : null;
}

/**
 * Whether this feature encloses an area, by its parameters alone (S6).
 *
 * What an outline and a cut-out both have to do: a shape with two ends has
 * nothing to cut out of the leather. Read from parameters rather than from
 * evaluated geometry, for the reason at the top of this file.
 */
export function enclosesArea(project: Project, feature: Feature): boolean {
  return declaresClosed(indexById(project), feature, new Set());
}

/**
 * Whether a feature is closed by its parameters alone.
 *
 * A shape that encloses an area, a closed drawn path, or a whole-run offset of
 * something closed. Read from parameters on purpose: see the module comment.
 */
function declaresClosed(
  byId: ReadonlyMap<FeatureId, Feature>,
  feature: Feature,
  visiting: Set<FeatureId>,
): boolean {
  const source = feature.source;
  switch (source.kind) {
    case 'path':
      return source.path.closed;
    case 'shape':
      return source.shape.type === 'rect' || source.shape.type === 'circle';
    case 'text':
      // Words enclose nothing, whatever shape the letters happen to make.
      return false;
    case 'measurement':
      // A dimension line is a line with two ends and a number over it.
      return false;
    case 'derived': {
      if (visiting.has(feature.id)) return false;

      // A **mirror** is an isometry: the image of a closed contour is closed,
      // and the image of an open run is open. So the answer is its source's,
      // whatever that is.
      //
      // An **offset** of a whole closed run is closed; a partial run is not,
      // because it stops at its anchors. Anything else cannot be said to
      // enclose an area from its parameters alone.
      const follows =
        source.op.type === 'mirror' ||
        (source.op.type === 'offset' && source.op.run.kind === 'whole');
      if (!follows) return false;

      const from = byId.get(source.sourceId);
      if (from === undefined) return false;
      visiting.add(feature.id);
      return declaresClosed(byId, from, visiting);
    }
  }
}

/** Whether following sources upstream from `startId` reaches `featureId`. */
/**
 * Whether following edges from `startId` ever reaches `featureId`.
 *
 * A walk rather than a chain: a feature can point at two things now, so the
 * frontier branches. `seen` keeps it finite even on a graph that is already
 * looped, which is exactly the graph this is asked about.
 */
function wouldLoop(
  byId: ReadonlyMap<FeatureId, Feature>,
  featureId: FeatureId,
  startId: FeatureId,
): boolean {
  const seen = new Set<FeatureId>();
  const frontier: FeatureId[] = [startId];

  while (frontier.length > 0) {
    const at = frontier.pop()!;
    if (at === featureId) return true;
    if (seen.has(at)) continue;
    seen.add(at);

    const feature = byId.get(at);
    if (feature !== undefined) frontier.push(...referencesOf(feature));
  }
  return false;
}

/**
 * Every feature on a cycle of edges, through sources, folds and dimensions
 * alike: those from which some edge leads back to themselves.
 *
 * Found in one pass (PERF-015) rather than by walking from every feature, which
 * on a chain of sources walked the chain once for each feature down it.
 * Tarjan's strongly connected components: a feature is on a cycle when its
 * component holds another feature, or it follows itself. An edge to a feature
 * that is not there leads nowhere, and a feature with no edges, drawn ones, is
 * on no cycle and need not be walked. The depth-first walk keeps its own
 * stack, since a chain can be deeper than the call stack is.
 */
export function featuresOnCycles(byId: ReadonlyMap<FeatureId, Feature>): Set<FeatureId> {
  const order = new Map<FeatureId, number>();
  const lowest = new Map<FeatureId, number>();
  const open: FeatureId[] = [];
  const isOpen = new Set<FeatureId>();
  const looped = new Set<FeatureId>();

  const walk: { id: FeatureId; edges: FeatureId[]; next: number }[] = [];
  /** Starts walking from a feature, unless it has no edges and so is on no cycle. */
  const enter = (id: FeatureId, feature: Feature): void => {
    const edges = referencesOf(feature);
    if (edges.length === 0) return;
    order.set(id, order.size);
    lowest.set(id, order.get(id)!);
    open.push(id);
    isOpen.add(id);
    walk.push({ id, edges, next: 0 });
  };

  for (const [root, rootFeature] of byId) {
    if (order.has(root)) continue;
    enter(root, rootFeature);

    while (walk.length > 0) {
      const at = walk.at(-1)!;
      if (at.next < at.edges.length) {
        const to = at.edges[at.next++]!;
        const target = byId.get(to);
        if (target === undefined) continue;
        if (!order.has(to)) enter(to, target);
        else if (isOpen.has(to)) lowest.set(at.id, Math.min(lowest.get(at.id)!, order.get(to)!));
        continue;
      }

      walk.pop();
      const parent = walk.at(-1);
      if (parent !== undefined) {
        lowest.set(parent.id, Math.min(lowest.get(parent.id)!, lowest.get(at.id)!));
      }
      if (lowest.get(at.id) !== order.get(at.id)) continue;

      // `at` heads a component: everything still open above it.
      const component: FeatureId[] = [];
      let member: FeatureId | undefined;
      do {
        member = open.pop()!;
        isOpen.delete(member);
        component.push(member);
      } while (member !== at.id);
      if (component.length > 1 || at.edges.includes(at.id)) {
        for (const id of component) looped.add(id);
      }
    }
  }

  return looped;
}

function allFeatures(project: Project): Feature[] {
  return project.parts.flatMap((part) => part.features);
}

/** First occurrence wins; a duplicated id is reported on its own. */
function indexById(project: Project): Map<FeatureId, Feature> {
  const byId = new Map<FeatureId, Feature>();
  for (const feature of allFeatures(project)) {
    if (!byId.has(feature.id)) byId.set(feature.id, feature);
  }
  return byId;
}

function replaceFeature(project: Project, replacement: Feature): Project {
  return {
    ...project,
    parts: project.parts.map((part) => ({
      ...part,
      features: part.features.map((f) => (f.id === replacement.id ? replacement : f)),
    })),
  };
}

/**
 * Why this feature, in this part, may not reach into another part, or `null`.
 *
 * A piece prints as everything it draws. A stitch line offset from another
 * part's outline, or a dimension to another part's corner, lies where *that*
 * part sits on the board — so the piece printed as far as the other one, and
 * moving a piece on the board changed how many sheets the pattern took (Q11).
 *
 * A **mirror** is the exception: its geometry is placed by its own axis, not
 * laid on its source, so a mirrored piece may follow the piece it mirrors
 * (Q8). Refused by commands only. A file from before this rule holds what it
 * holds, and opens.
 */
export function crossPartRefusal(
  project: Project,
  partId: PartId,
  feature: Feature,
): Problem | null {
  const partOf = new Map<string, Part>();
  for (const part of project.parts) {
    for (const existing of part.features) partOf.set(existing.id, part);
  }
  const elsewhere = (id: string): Part | undefined => {
    const part = partOf.get(id);
    return part === undefined || part.id === partId ? undefined : part;
  };

  if (feature.kind === 'measurement') {
    const other = elsewhere(feature.source.a.featureId) ?? elsewhere(feature.source.b.featureId);
    return other === undefined
      ? null
      : problem('MEASURE_ACROSS_PARTS', { otherPartName: other.name });
  }

  if (feature.kind === 'text-label' || feature.source.kind !== 'derived') return null;
  if (feature.source.op.type === 'mirror') return null;

  const sourceId = feature.source.sourceId;
  const other = elsewhere(sourceId);
  if (other === undefined) return null;
  const source = other.features.find((f) => f.id === sourceId);
  return problem('FOLLOWS_ANOTHER_PART', {
    featureId: feature.id,
    featureName: feature.name,
    sourceName: source?.name ?? 'That feature',
    otherPartName: other.name,
  });
}
