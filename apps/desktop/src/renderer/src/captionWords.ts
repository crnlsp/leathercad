import { pieceSize, turnedOver, type ResolvedPart } from '@leathercad/domain';
import { stitchingOf, type Caption } from '@leathercad/render';

import type { I18n } from '../../shared/i18n.js';
import { bare, pitch, typed } from '../../shared/lengths.js';

/**
 * What a piece is called on the board (R-01): "Card pocket ×2" and the size it
 * is cut at, "95 × 60 mm", over "52 holes · pitch 3.85 mm" — no ×1 for a piece
 * cut once, and every pitch it is stitched at. The size to a tenth of a
 * millimetre, no trailing zero: read at a glance, and Properties has the rest.
 *
 * The interface's words, so the app's (ADR 0018); `render` counts the holes
 * and places the lines. Paper keeps its own caption, "Card pocket — cut 2".
 */
export function captionOf({ t, list }: I18n, part: ResolvedPart): Caption {
  const named = part.part.name.trim();
  const name = named === '' ? t('caption.unnamed') : named;
  const { quantity } = part.part;
  const stitching = stitchingOf(part).map(({ holes, pitchMm }) =>
    t('caption.holes', { count: holes, pitch: pitch(pitchMm) }),
  );
  const turned = turnedOver(part.part);
  const size = pieceSize(part);
  return {
    name:
      turned > 0
        ? t('caption.cutMirrored', { name, drawn: quantity - turned, turned })
        : quantity > 1
          ? t('caption.cut', { name, quantity })
          : name,
    size:
      size === null
        ? null
        : t('caption.size', {
            width: bare(typed(size.widthMm, 1)),
            height: typed(size.heightMm, 1),
          }),
    detail: stitching.length === 0 ? null : list(stitching, 'unit'),
  };
}
