import {
  fitGusset,
  fitGussetRefusal,
  removeGussetFit,
  removeGussetFitRefusal,
  setSeamGusset,
  type Command,
} from '@leathercad/document';
import {
  gussetReading,
  isFitted,
  type GussetJoint,
  type Project,
  type Seam,
} from '@leathercad/domain';

import { gussetText } from './gusset.js';
import { useI18n } from './i18n.js';
import { ReasonedButton } from './ReasonedButton.js';
import { Select } from './Select.js';
import { HelpTip } from './Tooltip.js';

const JOINTS: readonly GussetJoint[] = ['turned', 'on-panel', 'round-panel'];

/**
 * Which side of a seam is a gusset and how it meets the other piece, the length
 * that needs, and *Fit gusset* (9.1c). Which piece and which joint are the
 * maker's to say: the length depends on both, and nothing drawn tells them. The
 * outline changes only when the maker fits it, which they can take back.
 */
export function GussetFields({
  project,
  seam,
  names,
  dispatch,
}: {
  project: Project;
  seam: Seam;
  /** The seam's two pieces, by name. */
  names: { readonly a: string; readonly b: string };
  dispatch: (command: Command) => void;
}) {
  const { t } = useI18n();
  const { gusset } = seam;
  const read = gussetReading(project, seam);
  const fitted = isFitted(seam);
  // Another answer takes the fit off, and *Remove fit* says why it cannot (S7).
  const kept = fitted ? removeGussetFitRefusal(project, seam.id) : null;
  const sides = (
    [
      { value: 'none', label: t('gusset.none') },
      { value: 'a', label: t('gusset.bendsRound', { gusset: names.a, panel: names.b }) },
      { value: 'b', label: t('gusset.bendsRound', { gusset: names.b, panel: names.a }) },
    ] as const
  ).map((side) => ({ ...side, disabled: kept !== null && side.value !== gusset?.side }));
  return (
    <>
      <div className="field">
        <span className="field-label">{t('gusset.side')}</span>
        <Select
          testId="gusset-side"
          label={t('gusset.side')}
          value={gusset?.side ?? 'none'}
          options={sides}
          onChange={(side) =>
            dispatch(
              setSeamGusset(
                seam.id,
                side === 'none'
                  ? undefined
                  : { side, ...(gusset?.joint === undefined ? {} : { joint: gusset.joint }) },
              ),
            )
          }
        />
      </div>
      {gusset !== undefined && (
        <div className="field">
          <span className="field-label">{t('gusset.joint')}</span>
          <Select
            testId="gusset-joint"
            label={t('gusset.joint')}
            value={gusset.joint ?? ''}
            options={[
              ...(gusset.joint === undefined ? [{ value: '', label: t('gusset.notSaid') }] : []),
              ...JOINTS.map((joint) => ({ value: joint, label: t(`gusset.joints.${joint}`) })),
            ]}
            onChange={(picked) => {
              const joint = JOINTS.find((each) => each === picked);
              if (joint !== undefined)
                dispatch(setSeamGusset(seam.id, { side: gusset.side, joint }));
            }}
          />
        </div>
      )}
      {read !== null && (
        <p className="panel-note" data-testid="gusset-reading">
          {gussetText(read, seam, t)} <HelpTip text={t('gusset.note')} />
        </p>
      )}
      {read?.kind === 'reading' && <p className="panel-note">{t('leather.tryFirst')}</p>}
      {fitted ? (
        <ReasonedButton
          testId="remove-gusset-fit"
          reason={kept}
          onClick={() => dispatch(removeGussetFit(seam.id))}
        >
          {t('gusset.remove')}
        </ReasonedButton>
      ) : (
        // Nothing to fit until there is a reading, and the note says what it needs.
        read?.kind === 'reading' && (
          <ReasonedButton
            testId="fit-gusset"
            reason={fitGussetRefusal(project, seam.id)}
            onClick={() => dispatch(fitGusset(seam.id))}
          >
            {t('gusset.fit')}
          </ReasonedButton>
        )
      )}
    </>
  );
}
