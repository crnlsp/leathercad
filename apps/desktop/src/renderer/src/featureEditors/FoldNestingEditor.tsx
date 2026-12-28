import { approxZero } from '@leathercad/core';
import {
  addFoldAllowance,
  addFoldAllowanceRefusal,
  removeFoldAllowance,
  removeFoldAllowanceRefusal,
  type Command,
} from '@leathercad/document';
import {
  foldAllowance,
  foldRings,
  outlineOpenedAt,
  type FoldLine,
  type FoldNesting,
  type Project,
} from '@leathercad/domain';
import { useRef } from 'react';

import { allowanceText, foldedWith, foldsWithChoices, openedBy } from '../foldAllowance.js';
import { useI18n } from '../i18n.js';
import { THICKNESS_UNIT, toolSize, typed } from '../../../shared/lengths.js';
import { restOnCellOf } from '../modalKeys.js';
import { NumberField } from '../NumberField.js';
import { pressOf } from '../PanelFold.js';
import { ActionButton, ReasonedButton } from '../ReasonedButton.js';
import { Select } from '../Select.js';
import { HelpTip } from '../Tooltip.js';

/**
 * What a fold folds with, and how much longer its outer piece must be for it
 * (9.1a). Which piece, which layer this one is and what lies between are the
 * maker's to say. The allowance is read from them and the pieces' thickness, and
 * changes the outline only when the maker adds it, which they can take back.
 */
export function FoldNestingEditor({
  project,
  feature,
  onNesting,
  dispatch,
}: {
  project: Project;
  feature: FoldLine;
  onNesting: (nesting: FoldNesting | undefined) => void;
  dispatch: (command: Command) => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const { nesting } = feature;
  const allowance = foldAllowance(project, feature.id);
  const applied = outlineOpenedAt(project, feature.id);
  const ring = foldRings(project)(feature);
  const betweenInput = useRef<HTMLInputElement>(null);
  const longer = applied !== null && openedBy(project, applied.outline.id) !== null;
  return (
    <>
      <div className="field">
        <span className="field-label">
          {t('fold.with')}
          {allowance?.kind === 'not-said' && (
            // Nothing is wrong with a fold that says nothing: what saying it is
            // for is asked, not told.
            <HelpTip testId="fold-invite" text={allowanceText(allowance, i18n)} />
          )}
        </span>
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
            inputRef={betweenInput}
            onCommit={(betweenMm) => onNesting({ ...nesting, betweenMm })}
          />
          {ring !== undefined && approxZero(nesting.betweenMm) && (
            // Offered, never filled in: only the maker knows whether the ring
            // lies between the two pieces, or both go round it.
            <div className="action-row">
              <ActionButton
                testId="put-ring-between"
                reason={null}
                hint={t('ring.putBetweenNote')}
                onClick={(event) => {
                  // The button goes once there is something between.
                  if (pressOf(event) === 'keyboard') restOnCellOf(betweenInput.current);
                  onNesting({ ...nesting, betweenMm: ring.thicknessMm });
                }}
              >
                {t('ring.putBetween', {
                  name: ring.name,
                  thickness: toolSize(typed(ring.thicknessMm)),
                })}
              </ActionButton>
            </div>
          )}
        </>
      )}
      {allowance !== null && allowance.kind !== 'not-said' && (
        <p className="panel-note" data-testid="fold-allowance">
          {allowanceText(allowance, i18n, longer)} <HelpTip text={t('fold.note')} />
        </p>
      )}
      {allowance?.kind === 'reading' && <p className="panel-note">{t('leather.tryFirst')}</p>}
      {applied !== null ? (
        <ReasonedButton
          testId="remove-fold-allowance"
          reason={removeFoldAllowanceRefusal(project, feature.id)}
          onClick={() => dispatch(removeFoldAllowance(feature.id))}
        >
          {t('fold.remove')}
        </ReasonedButton>
      ) : (
        // Nothing to add until there is a reading, and the note says what it needs.
        allowance?.kind === 'reading' && (
          <ReasonedButton
            testId="add-fold-allowance"
            reason={addFoldAllowanceRefusal(project, feature.id)}
            onClick={() => dispatch(addFoldAllowance(feature.id))}
          >
            {t('fold.add')}
          </ReasonedButton>
        )
      )}
    </>
  );
}
