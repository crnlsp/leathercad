import type { Mm } from '@leathercad/core';
import {
  evaluate,
  type FeatureId,
  type FoldAllowance,
  type FoldLine,
  type FoldNesting,
  type PartId,
  type Project,
} from '@leathercad/domain';

import type { I18n } from '../../shared/i18n.js';
import { reading } from '../../shared/lengths.js';
import type { SelectOption } from './Select.js';

/** The choice that says nothing of another piece. No piece's id: an id is never empty. */
export const NOT_SAID = '';

/**
 * The pieces a fold can fold with (9.1a): every piece but its own, after
 * saying none. One it names that has been deleted is listed as gone, so the
 * choice is seen and can be changed.
 */
export function foldsWithChoices(
  project: Project,
  fold: FoldLine,
  { t }: I18n,
): readonly SelectOption[] {
  const others = project.parts.filter((part) => !part.features.some((f) => f.id === fold.id));
  const named = fold.nesting?.otherPartId;
  const gone = named !== undefined && !others.some((part) => part.id === named);
  return [
    { value: NOT_SAID, label: t('fold.none') },
    ...(gone ? [{ value: named, label: t('fold.gone') }] : []),
    ...others.map((part) => ({ value: part.id, label: part.name })),
  ];
}

/**
 * A fold told which piece it folds with, keeping what it already said of the
 * layers. First said, it agrees with a fold on that piece that already names
 * this one: the other layer, round the same thing, so the two do not each call
 * their own piece the longer. With none, its own piece is outside with nothing
 * between: the piece drawn too short is the outer one, and its fold is where
 * that is looked for.
 */
export function foldedWith(
  project: Project,
  fold: FoldLine,
  otherPartId: PartId,
): FoldNesting | undefined {
  if (otherPartId === NOT_SAID) return undefined;
  if (fold.nesting !== undefined) return { ...fold.nesting, otherPartId };
  const own = project.parts.find((part) => part.features.some((f) => f.id === fold.id));
  const said = project.parts
    .find((part) => part.id === otherPartId)
    ?.features.flatMap((f) =>
      f.kind === 'fold-line' && f.nesting !== undefined ? [f.nesting] : [],
    )
    .find((nesting) => nesting.otherPartId === own?.id);
  return said === undefined
    ? { layer: 'outer', betweenMm: 0, otherPartId }
    : {
        layer: said.layer === 'outer' ? 'inner' : 'outer',
        betweenMm: said.betweenMm,
        otherPartId,
      };
}

/**
 * What a fold's allowance says, or the one thing it needs before it can: the
 * outer piece is always named as the one to be longer, and a piece whose
 * thickness is not said by its name. `added` once the outer is this much longer.
 */
export function allowanceText(allowance: FoldAllowance, { t, list }: I18n, added = false): string {
  switch (allowance.kind) {
    case 'reading':
      return t(added ? 'fold.applied' : 'fold.reading', {
        outer: allowance.outer.name,
        inner: allowance.inner.name,
        allowance: reading(allowance.allowanceMm),
      });
    case 'not-said':
      return t('fold.invite');
    case 'other-piece-gone':
      return t('fold.goneNote');
    case 'thickness-not-said':
      return t('fold.thicknessNotSaid', {
        count: allowance.parts.length,
        pieces: list(allowance.parts.map((part) => part.name)),
      });
  }
}

/**
 * How much longer than it was drawn an outline is for its fold (9.1b), or null
 * when it is as it was drawn: no allowance is on it, or it could not be added.
 */
export function openedBy(project: Project, outlineId: FeatureId): Mm | null {
  for (const part of evaluate(project).parts) {
    const entry = part.features.find((each) => each.feature.id === outlineId);
    if (entry !== undefined) return entry.ok ? (entry.opened?.allowanceMm ?? null) : null;
  }
  return null;
}
