import type { Derivation } from '@leathercad/domain';

import { THICKNESS_UNIT } from '../../../shared/lengths.js';
import { NumberField } from '../NumberField.js';
import { useI18n } from '../i18n.js';

type BandOp = Extract<Derivation, { type: 'skive-band' }>;

/**
 * A skive band (9.21): how far in from the edge the leather is thinned, and
 * how thick it is left there. Both are the maker's; the band's edges follow
 * the outline, so neither copies it.
 */
export function SkiveBandEditor({ op, onChange }: { op: BandOp; onChange: (op: BandOp) => void }) {
  const { t } = useI18n();
  return (
    <>
      <NumberField
        label={t('editor.width')}
        value={op.widthMm}
        min={0.1}
        step={0.5}
        onCommit={(widthMm) => onChange({ ...op, widthMm })}
      />
      <NumberField
        label={t('editor.thicknessLeft')}
        value={op.thicknessLeftMm}
        min={0.1}
        suffix={THICKNESS_UNIT}
        step={0.1}
        onCommit={(thicknessLeftMm) => onChange({ ...op, thicknessLeftMm })}
      />
    </>
  );
}
