import { QUANTUM_MM, approxZero, type Mm } from '@leathercad/core';
import {
  evaluate,
  fitsIn,
  isFitted,
  type FeatureId,
  type GussetReading,
  type Project,
  type Seam,
} from '@leathercad/domain';

import type { Translate } from '../../shared/i18n.js';
import { reading } from '../../shared/lengths.js';

/**
 * What a seam's gusset reads: what each side needs and the difference, or the
 * one thing that stops it (9.1c). `seam` is the one read.
 */
export function gussetText(read: GussetReading, seam: Seam, t: Translate): string {
  const pieces = { gusset: read.gusset?.name ?? '', panel: read.panel?.name ?? '' };
  if (read.kind === 'not-read') {
    return t(`problems.GUSSET_FIT_REFUSED.reason.${read.why}`, pieces);
  }
  const lengths = {
    ...pieces,
    needed: reading(read.neededMm),
    own: reading(read.gussetMm),
    along: reading(read.panelMm),
  };
  if (approxZero(read.differenceMm, QUANTUM_MM)) {
    return t(isFitted(seam) ? 'gusset.fitted' : 'gusset.right', lengths);
  }
  return t(read.differenceMm > 0 ? 'gusset.longer' : 'gusset.shorter', {
    ...lengths,
    difference: reading(Math.abs(read.differenceMm)),
  });
}

/** The seam a gusset's outline is fitted to, and by how much, or null when it is as it was drawn. */
export function fittedBy(
  project: Project,
  outlineId: FeatureId,
): {
  readonly panel: string;
  /** Null when it could not be. */ readonly changeMm: Mm | null;
} | null {
  const fit = fitsIn(project).get(outlineId);
  if (fit === undefined) return null;
  const panelSide = fit.seam.gusset.side === 'a' ? fit.seam.b : fit.seam.a;
  const panel =
    project.parts.find((part) => part.features.some((f) => f.id === panelSide.holeSetId))?.name ??
    '';
  for (const part of evaluate(project).parts) {
    const entry = part.features.find((each) => each.feature.id === outlineId);
    if (entry !== undefined) {
      return { panel, changeMm: entry.ok ? (entry.fitted?.changeMm ?? null) : null };
    }
  }
  return null;
}
