import type { FoldLine } from '@leathercad/domain';

import { useI18n } from '../i18n.js';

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
    <>
      <label className="field">
        <span className="field-label">{t('editor.direction')}</span>
        <select
          data-testid="fold-direction"
          value={feature.direction}
          onChange={(event) => onDirection(event.target.value as FoldLine['direction'])}
        >
          <option value="valley">{t('editor.fold.valley')}</option>
          <option value="mountain">{t('editor.fold.mountain')}</option>
        </select>
      </label>
    </>
  );
}
