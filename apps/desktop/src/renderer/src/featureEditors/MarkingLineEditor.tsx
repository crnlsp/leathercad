import type { MarkingLine } from '@leathercad/domain';

import { useI18n } from '../i18n.js';
import { Select } from '../Select.js';

const PURPOSES: readonly MarkingLine['purpose'][] = [
  'glue-area',
  'alignment',
  'logo',
  'skive',
  'other',
];

/**
 * What a printed guide is for.
 *
 * The purpose is the whole feature: a marking line is never cut and never
 * stitched, so what it *means* is the only thing distinguishing one from
 * another on the template.
 */
export function MarkingLineEditor({
  feature,
  onChange,
}: {
  feature: MarkingLine;
  onChange: (next: MarkingLine) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="field">
      <span className="field-label">{t('editor.purpose')}</span>
      <Select
        testId="marking-purpose"
        label={t('editor.purpose')}
        value={feature.purpose}
        options={PURPOSES.map((purpose) => ({
          value: purpose,
          label: t(`editor.marking.${purpose}`),
        }))}
        onChange={(purpose) => onChange({ ...feature, purpose })}
      />
    </div>
  );
}
