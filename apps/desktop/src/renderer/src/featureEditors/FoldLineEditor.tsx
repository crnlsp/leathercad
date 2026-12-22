import type { FoldLine } from '@leathercad/domain';

import { NumberField } from '../NumberField.js';
import { useI18n } from '../i18n.js';
import { Select } from '../Select.js';

/**
 * Which way the leather bends, and how thick it is where it bends.
 *
 * Thickness is stored and nothing consumes it yet — bend allowance is roadmap
 * 9.1.
 * It is editable anyway because 4.1 deliberately stored it, and a field that
 * is written but unreachable is how stored-but-unreachable becomes
 * stored-but-wrong.
 *
 * **Blank means no override**, and is shown blank rather than as `0`: 0 mm
 * reads as a claim that the leather has no thickness, which is a different and
 * false statement from not having said. Clearing the field drops the stored
 * value entirely.
 */
export function FoldLineEditor({
  feature,
  onDirection,
  onThickness,
}: {
  feature: FoldLine;
  onDirection: (next: FoldLine['direction']) => void;
  onThickness: (next: number | undefined) => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <div className="field">
        <span className="field-label">{t('editor.direction')}</span>
        <Select
          testId="fold-direction"
          label={t('editor.direction')}
          value={feature.direction}
          options={(['valley', 'mountain'] as const).map((direction) => ({
            value: direction,
            label: t(`editor.fold.${direction}`),
          }))}
          onChange={onDirection}
        />
      </div>
      <NumberField
        label={t('editor.thickness')}
        value={feature.materialThicknessMm ?? null}
        placeholder={t('editor.notSet')}
        // Leather has thickness. A typed 0 is clamped up rather than stored,
        // and "no override" is said by clearing the field, not by zero.
        min={0.1}
        step={0.2}
        onCommit={(mm) => onThickness(mm)}
        onClear={() => onThickness(undefined)}
      />
    </>
  );
}
