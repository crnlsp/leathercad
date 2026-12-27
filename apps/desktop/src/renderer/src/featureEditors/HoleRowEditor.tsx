import { quantise } from '@leathercad/core';
import { MIN_PITCH_MM, type Derivation, type Fastener, type HoleRow } from '@leathercad/domain';

import { TOOL_UNIT } from '../../../shared/lengths.js';
import { diameterRefusal } from '../fastener.js';
import { NumberField } from '../NumberField.js';
import { useI18n } from '../i18n.js';
import { useKeysInSentences } from '../keyCaps.js';
import { SPACING_DECIMALS } from '../spacing.js';
import { FastenerFields } from './FastenerFields.js';

type RowOp = Extract<Derivation, { type: 'hole-row' }>;

/**
 * A row of holes (4.14): how far apart and how big, then what they are for (9.3a).
 *
 * The diameter is asked for and the radius stored, as a hardware hole's is —
 * halved, then quantised, so the stored number lands on the storage grid.
 * There is no iron: the holes are punched, and the pitch is the maker's.
 */
export function HoleRowEditor({
  feature,
  op,
  onChange,
  onFastener,
}: {
  feature: HoleRow;
  op: RowOp;
  onChange: (op: RowOp) => void;
  onFastener: (fastener: Fastener | undefined) => void;
}) {
  const { t } = useI18n();
  const keys = useKeysInSentences();
  return (
    <>
      <NumberField
        label={t('editor.pitch')}
        value={op.pitchMm}
        // The hole set's floor, which evaluation refuses under too (5.6).
        min={MIN_PITCH_MM}
        precision={SPACING_DECIMALS}
        suffix={TOOL_UNIT}
        onCommit={(pitchMm) => onChange({ ...op, pitchMm })}
      />
      <NumberField
        label={t('editor.diameter')}
        value={op.radiusMm * 2}
        min={0.01}
        suffix={TOOL_UNIT}
        refuse={(diameterMm) =>
          diameterRefusal(diameterMm, feature.fastener, { t, enter: keys['enter'] ?? '' })
        }
        onCommit={(diameter) => onChange({ ...op, radiusMm: quantise(diameter / 2) })}
      />
      <FastenerFields key={feature.id} hole={feature} onChange={onFastener} />
    </>
  );
}
