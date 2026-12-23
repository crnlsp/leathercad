import { foldAllowance, type FoldLine, type FoldNesting, type Project } from '@leathercad/domain';

import { allowanceText, foldedWith, foldsWithChoices } from '../foldAllowance.js';
import { useI18n } from '../i18n.js';
import { THICKNESS_UNIT } from '../../../shared/lengths.js';
import { NumberField } from '../NumberField.js';
import { Select } from '../Select.js';
import { HelpTip } from '../Tooltip.js';

/**
 * What a fold folds with, and how much longer its outer piece must be for it
 * (9.1a). Which piece, which layer this one is and what lies between are the
 * maker's to say; the allowance is read from them and the pieces' thickness,
 * and changes nothing drawn.
 */
export function FoldNestingEditor({
  project,
  feature,
  onNesting,
}: {
  project: Project;
  feature: FoldLine;
  onNesting: (nesting: FoldNesting | undefined) => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const { nesting } = feature;
  const allowance = foldAllowance(project, feature.id);
  return (
    <>
      <div className="field">
        <span className="field-label">{t('fold.with')}</span>
        <Select
          testId="fold-with"
          label={t('fold.with')}
          value={nesting?.otherPartId ?? ''}
          options={foldsWithChoices(project, feature, i18n)}
          onChange={(partId) => onNesting(foldedWith(project, feature, partId))}
        />
      </div>
      {nesting !== undefined && (
        <>
          <div className="field">
            <span className="field-label">{t('fold.layer')}</span>
            <Select
              testId="fold-layer"
              label={t('fold.layer')}
              value={nesting.layer}
              options={(['outer', 'inner'] as const).map((layer) => ({
                value: layer,
                label: t(`fold.${layer}`),
              }))}
              onChange={(layer) => onNesting({ ...nesting, layer })}
            />
          </div>
          <NumberField
            label={t('fold.between')}
            value={nesting.betweenMm}
            min={0}
            step={0.5}
            // A thickness, read beside the pieces' own.
            suffix={THICKNESS_UNIT}
            onCommit={(betweenMm) => onNesting({ ...nesting, betweenMm })}
          />
        </>
      )}
      {allowance !== null && (
        <p className="panel-note" data-testid="fold-allowance">
          {allowanceText(allowance, i18n)} <HelpTip text={t('fold.note')} />
        </p>
      )}
    </>
  );
}
