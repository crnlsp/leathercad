import { turnedOver, type Part } from '@leathercad/domain';

import type { Translate } from '../../shared/i18n.js';

/** "Card pocket ×2", as the board's caption names it (R-01). */
export function pieceName(part: Part, t: Translate): string {
  const turned = turnedOver(part);
  if (turned > 0) {
    return t('caption.cutMirrored', {
      name: part.name,
      drawn: part.quantity - turned,
      turned,
    });
  }
  return part.quantity > 1
    ? t('caption.cut', { name: part.name, quantity: part.quantity })
    : part.name;
}
