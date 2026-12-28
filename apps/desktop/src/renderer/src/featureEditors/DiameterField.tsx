import { quantise, type Mm } from '@leathercad/core';
import type { Fastener } from '@leathercad/domain';

import { TOOL_UNIT } from '../../../shared/lengths.js';
import { diameterRefusal } from '../fastener.js';
import { useI18n } from '../i18n.js';
import { useKeysInSentences } from '../keyCaps.js';
import { NumberField } from '../NumberField.js';

/**
 * The size of a punched hole whose place is a rule and not a circle: a row's
 * (4.14), or one kept from an edge (9.24b).
 *
 * The diameter is asked for and the radius stored, as a hardware hole's is —
 * halved, then quantised, so the stored number lands on the storage grid.
 */
export function DiameterField({
  radiusMm,
  fastener,
  onRadius,
}: {
  radiusMm: Mm;
  /** What the hole is for, which it is no wider than (9.3a). */
  fastener: Fastener | undefined;
  onRadius: (radiusMm: Mm) => void;
}) {
  const { t } = useI18n();
  const keys = useKeysInSentences();
  return (
    <NumberField
      label={t('editor.diameter')}
      value={radiusMm * 2}
      min={0.01}
      suffix={TOOL_UNIT}
      refuse={(diameterMm) =>
        diameterRefusal(diameterMm, fastener, { t, enter: keys['enter'] ?? '' })
      }
      onCommit={(diameter) => onRadius(quantise(diameter / 2))}
    />
  );
}
