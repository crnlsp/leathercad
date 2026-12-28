import type { ReactNode } from 'react';

import { MIN_PITCH_MM, type Derivation, type Fastener, type HoleRow } from '@leathercad/domain';

import { TOOL_UNIT } from '../../../shared/lengths.js';
import { NumberField } from '../NumberField.js';
import { useI18n } from '../i18n.js';
import { SPACING_DECIMALS } from '../spacing.js';
import { DiameterField } from './DiameterField.js';
import { FastenerFields } from './FastenerFields.js';

type RowOp = Extract<Derivation, { type: 'hole-row' }>;

/**
 * A row of holes (4.14): how far apart and how big, then what they are for (9.3a).
 * There is no iron: the holes are punched, and the pitch is the maker's.
 */
export function HoleRowEditor({
  feature,
  op,
  onChange,
  onFastener,
  onKeep,
  listed,
}: {
  feature: HoleRow;
  op: RowOp;
  onChange: (op: RowOp) => void;
  onFastener: (fastener: Fastener | undefined) => void;
  /** Keeps its hardware in the maker's list; null when it is there. */
  onKeep: (() => void) | null;
  /** The maker's list to choose from (9.3b). */
  listed: ReactNode;
}) {
  const { t } = useI18n();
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
      <DiameterField
        radiusMm={op.radiusMm}
        fastener={feature.fastener}
        onRadius={(radiusMm) => onChange({ ...op, radiusMm })}
      />
      {listed}
      <FastenerFields key={feature.id} hole={feature} onChange={onFastener} onKeep={onKeep} />
    </>
  );
}
