import type { Selection } from '@leathercad/document';
import type { Feature, Part, Project } from '@leathercad/domain';

import type { I18n, Translate } from '../../shared/i18n.js';
import { pieceName } from './pieceName.js';
import { selectedCount, trailOf } from './propertyFacts.js';

/** Several things selected, called what they are: pieces, or features (X9). */
export function manySelectedText(many: ReturnType<typeof selectedCount>, t: Translate): string {
  return many.of === 'pieces'
    ? t('properties.manyPartsSelected', { count: many.count })
    : t('properties.manySelected', { count: many.count });
}

/**
 * Where a feature is, under its name in Properties: the piece it is on, with
 * how many are cut when that is more than one, then what it follows —
 * "Card pocket ×2 › Stitch line". What it is comes last, and only when its
 * name does not say so: "Outer › Cut-out" under a hole named *Thumb notch*.
 *
 * An outline is titled by its piece, so its trail is the outline's own name,
 * as the Parts row picked has it.
 */
export function headerTrail(
  project: Project,
  part: Part,
  feature: Feature,
  t: Translate,
): readonly string[] {
  const kind = kindOf(feature);
  if (kind === 'outline') return [feature.name];
  const says = t(`featureKind.${kind}`);
  const named = feature.name.toLocaleLowerCase().startsWith(says.toLocaleLowerCase());
  return [pieceName(part, t), ...trailOf(project, feature), ...(named ? [] : [says])];
}

/**
 * What a feature is, in the maker's words: the ones the drawing modes already
 * use — not the model's "cut line (outer)" beside a feature named "Outline"
 * (F.1). A cut contour is two things to a maker.
 */
function kindOf(feature: Feature): Exclude<Feature['kind'], 'cut-contour'> | 'outline' | 'cut-out' {
  if (feature.kind !== 'cut-contour') return feature.kind;
  return feature.role === 'outer' ? 'outline' : 'cut-out';
}

/**
 * What the board's selection is, said politely after it changes (X21): "2
 * pieces selected: Outer, Pocket", or "3 features selected in Outer". Nothing
 * for no selection, and for a guide, which Properties names.
 */
export function selectionAnnouncement(
  project: Project,
  selection: Selection,
  { t, list }: I18n,
): string {
  if (selection.guide !== undefined) return '';
  const pieces = project.parts.filter(
    (part) =>
      selection.parts.has(part.id) || part.features.some((f) => selection.features.has(f.id)),
  );
  if (pieces.length === 0) return '';
  const names = list(
    pieces.map((part) => (part.name.trim() === '' ? t('caption.unnamed') : part.name.trim())),
  );
  const many = selectedCount(project, selection.features, selection.parts);
  return many.of === 'pieces'
    ? t('status.announcePieces', { count: many.count, names })
    : t('status.announceFeatures', { count: many.count, names });
}
