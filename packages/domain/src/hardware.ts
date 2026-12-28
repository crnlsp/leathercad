import {
  COORDINATE_LIMIT_MM,
  QUANTUM_MM,
  approxLte,
  cleanName,
  quantise,
  type Mm,
} from '@leathercad/core';

import type {
  Feature,
  FeatureId,
  FoldHardware,
  FoldLine,
  HardwareHole,
  HoleRow,
  Project,
} from './feature.js';

/** A feature a punch makes: one hole for a piece of hardware, or a row of them. */
export type PunchedFeature = HardwareHole | HoleRow;

export function isPunched(feature: Feature): feature is PunchedFeature {
  return feature.kind === 'hardware-hole' || feature.kind === 'hole-row';
}

/**
 * The hole a counterpart mirrors, however many mirrors away, or the hole
 * itself: whose type, fastener and tick (9.38) are the ones to read (9.3a).
 *
 * A counterpart owns its axis and its glide and nothing else (ADR 0012), so
 * what it is for is its original's, as its size is, and the two halves of a
 * pair cannot disagree. A type, a fastener or a tick stored on a counterpart is
 * never read. A row stops at itself: the line it follows is no hole.
 *
 * Takes the project once and answers for many holes, looking features up only
 * once a hole mirrors another.
 */
export function hardwareOriginals(project: Project): (feature: PunchedFeature) => PunchedFeature {
  return originalsAmong(project, isPunched);
}

/** What a mirrored feature is a counterpart of, followed while it is one of these. */
function originalsAmong<F extends Feature>(
  project: Project,
  isOne: (feature: Feature) => feature is F,
): (feature: F) => F {
  let byId: ReadonlyMap<FeatureId, Feature> | null = null;
  return (feature) => {
    const seen = new Set<FeatureId>();
    let at = feature;
    while (at.source.kind === 'derived' && at.source.op.type === 'mirror' && !seen.has(at.id)) {
      seen.add(at.id);
      byId ??= new Map(project.parts.flatMap((part) => part.features.map((f) => [f.id, f])));
      const next = byId.get(at.source.sourceId);
      if (next === undefined || !isOne(next)) return at;
      at = next;
    }
    return at;
  };
}

const isFold = (feature: Feature): feature is FoldLine => feature.kind === 'fold-line';

/** What a feature goes round, if it is a fold said to go round a ring or a buckle. */
export type FoldRings = (feature: Feature) => FoldHardware | undefined;

/** The fold whose ring each fold of a project goes round: itself, or the one it mirrors. */
export function foldOriginals(project: Project): (fold: FoldLine) => FoldLine {
  return originalsAmong(project, isFold);
}

/**
 * The ring or buckle each fold of a project goes round (9.39): each one its
 * original's, as a mirrored hole's hardware is, and one stored on a counterpart
 * is never read.
 */
export function foldRings(project: Project): FoldRings {
  const originalOf = foldOriginals(project);
  return (feature) => (isFold(feature) ? originalOf(feature).holds : undefined);
}

/** How wide the hardware a feature's holes are for is; undefined where none is said. */
export type HardwareWidths = (feature: Feature) => Mm | undefined;

/**
 * The widths a project's holes are judged at (9.23b): each one its original's,
 * so a mirrored hole hits things with the cap it is drawn with.
 */
export function hardwareWidths(project: Project): HardwareWidths {
  const originalOf = hardwareOriginals(project);
  return (feature) => (isPunched(feature) ? originalOf(feature).fastener?.widthMm : undefined);
}

/**
 * A feature about to stop mirroring — frozen, or copied without its original —
 * with its original's hardware made its own; anything else, as it was.
 */
export function withOwnHardware<F extends Feature>(project: Project, feature: F): F;
export function withOwnHardware(project: Project, feature: Feature): Feature {
  if (isFold(feature)) {
    const holds = foldRings(project)(feature);
    if (holds === feature.holds) return feature;
    const { holds: _claimed, ...own } = feature;
    return holds === undefined ? own : { ...own, holds };
  }
  if (!isPunched(feature)) return feature;
  const original = hardwareOriginals(project)(feature);
  if (original === feature) return feature;
  const own = {
    ...withoutHardware(feature),
    ...(original.fastener === undefined ? {} : { fastener: original.fastener }),
  };
  if (own.kind !== 'hardware-hole' || original.kind !== 'hardware-hole') return own;
  const { hardwareType, countedElsewhere } = original;
  return { ...own, hardwareType, ...(countedElsewhere === undefined ? {} : { countedElsewhere }) };
}

/** A feature saying nothing of its hardware but its type, as a counterpart is made (9.3a). */
export function withoutHardware(feature: Feature): Feature {
  if (isFold(feature) && feature.holds !== undefined) {
    const { holds: _ring, ...fold } = feature;
    return fold;
  }
  if (!isPunched(feature)) return feature;
  const { fastener: _fastener, ...rest } = feature;
  if (rest.kind !== 'hardware-hole') return rest;
  const { countedElsewhere: _tick, ...hole } = rest;
  return hole;
}

/** The radius of the punch that makes it; null for a counterpart, which has none of its own. */
export function punchRadius(feature: PunchedFeature): Mm | null {
  const { source } = feature;
  switch (source.kind) {
    case 'shape':
      return source.shape.type === 'circle' ? source.shape.radius : null;
    case 'path': {
      // A counterpart frozen: the circle it drew.
      const [only] = source.path.segments;
      return only?.kind === 'arc' ? only.radius : null;
    }
    case 'derived':
      return source.op.type === 'hole-row' || source.op.type === 'from-edge'
        ? source.op.radiusMm
        : null;
    default:
      return null;
  }
}

/**
 * What hardware may be called: anything with something in it to read, once a
 * name is made safe to show. The one rule, for the command that says it and for
 * the file that keeps it, so whatever opens can be edited.
 */
export function isHardwareName(name: string): boolean {
  return shownName(name) !== '';
}

/** A name as a file has it, made safe to show and without what is round it, as a field keeps one. */
export const shownName = (name: string): string => cleanName(name).trim();

/** How wide hardware may be: something once stored to the quantum, and within the file's limit. */
export function isHardwareWidth(widthMm: Mm): boolean {
  return widthMm > 0 && widthMm <= COORDINATE_LIMIT_MM && quantise(widthMm) > 0;
}

/**
 * Whether hardware `widthMm` across covers a hole of this radius, so has
 * something to hold by. A typed diameter is halved onto the storage grid, which
 * may round it up by half a quantum, so a width typed the same still covers it.
 */
export function fastenerCovers(widthMm: Mm, radiusMm: Mm): boolean {
  return approxLte(radiusMm, widthMm / 2 + QUANTUM_MM / 2);
}
