import type { FoldLine } from '@leathercad/domain';

import { useI18n } from '../i18n.js';
import { Select } from '../Select.js';

/** Which way the leather bends. */
export function FoldLineEditor({
  feature,
  onDirection,
}: {
  feature: FoldLine;
  onDirection: (next: FoldLine['direction']) => void;
}) {
  const { t } = useI18n();
  return (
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
  );
}
