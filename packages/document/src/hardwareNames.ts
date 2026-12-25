import { formatEditable, type Mm } from '@leathercad/core';
import {
  hardwareOriginals,
  isPunched,
  punchRadius,
  type Feature,
  type FeatureId,
  type HardwareHole,
  type Project,
  type PunchedFeature,
} from '@leathercad/domain';

const HARDWARE_NAMES: Readonly<Record<HardwareHole['hardwareType'], string>> = {
  rivet: 'Rivet',
  snap: 'Snap',
  screw: 'Screw',
  eyelet: 'Eyelet',
  stud: 'Stud',
  other: 'Hole',
};

/** What a counterpart's name adds to its original's. */
export const MIRRORED = ' mirrored';

/** The name a row of holes is given. */
export const ROW_NAME = 'Row of holes';

/** The name a new hole is given: "Rivet 4 mm", not "4.00", and "2.5" rather than "2.50". */
export function holeName(hardwareType: HardwareHole['hardwareType'], radiusMm: Mm): string {
  return `${HARDWARE_NAMES[hardwareType]} ${formatEditable(radiusMm * 2, 2)} mm`;
}

/**
 * The name a hole or a row is given (9.3a): the hardware's own, or what the
 * punch and its type say. Null for a counterpart of nothing, which has no size.
 */
function givenName(original: PunchedFeature): string | null {
  const { fastener } = original;
  if (original.kind === 'hole-row') {
    return fastener === undefined ? ROW_NAME : `${ROW_NAME} (${fastener.name})`;
  }
  if (fastener !== undefined) return fastener.name;
  const radiusMm = punchRadius(original);
  return radiusMm === null ? null : holeName(original.hardwareType, radiusMm);
}

/**
 * `after`, with every hole that wore the name it was given in `before` wearing
 * the one its hardware now gives it (H9).
 *
 * Nothing says which names were given, so a name is one when it is exactly what
 * would have been written, counterparts' ` mirrored` and all. Anything else the
 * maker typed, and is never touched. A counterpart's changes with its
 * original's, locked or not, as its place does.
 */
export function withHardwareNames(before: Project, after: Project): Project {
  if (before === after) return after;
  const wasOriginal = hardwareOriginals(before);
  const isOriginal = hardwareOriginals(after);
  const was = new Map<FeatureId, string | null>();
  for (const part of before.parts) {
    for (const f of part.features) if (isPunched(f)) was.set(f.id, givenName(wasOriginal(f)));
  }

  const renamed = (feature: Feature): Feature => {
    if (!isPunched(feature)) return feature;
    const given = was.get(feature.id);
    const now = givenName(isOriginal(feature));
    if (given === undefined || given === null || now === null || given === now) return feature;
    if (!feature.name.startsWith(given)) return feature;
    const rest = feature.name.slice(given.length);
    return rest.replaceAll(MIRRORED, '') === '' ? { ...feature, name: now + rest } : feature;
  };
  return {
    ...after,
    parts: after.parts.map((part) => {
      const features = part.features.map(renamed);
      return features.some((f, i) => f !== part.features[i]) ? { ...part, features } : part;
    }),
  };
}
