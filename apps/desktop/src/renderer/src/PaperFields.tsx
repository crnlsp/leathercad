import { setPageSetup, type DocumentStore } from '@leathercad/document';
import { PAPER_NAMES, type Orientation, type PaperName, type Project } from '@leathercad/domain';
import { useId } from 'react';

import { useI18n } from './i18n.js';
import { Icon } from './icons/Icon.js';
import { Select } from './Select.js';
import { describeChoice } from './sheetWords.js';
import { paperOptionsFor, type PaperOption } from './sheets.js';
import { Tooltip } from './Tooltip.js';

const ORIENTATIONS: readonly Orientation[] = ['portrait', 'landscape'];

/** A paper and which way up it lies. */
export interface PaperChoice {
  readonly paper: PaperName;
  readonly orientation: Orientation;
}

/**
 * The one control for a paper and which way up (U.29).
 *
 * Given `options` — the sheet plan on every paper that can hold the project —
 * each paper says how many sheets it takes and each way up what it comes to,
 * and one that is not among them cannot be chosen. Without them it only asks.
 */
export function PaperFields({
  value,
  onChange,
  options,
  testPrefix = '',
  headed = false,
}: {
  value: PaperChoice;
  onChange: (choice: PaperChoice) => void;
  options?: readonly PaperOption[];
  /** Keeps apart the ones that can be on screen together. */
  testPrefix?: string;
  /**
   * Properties on the Sheets view: under a heading that already says *Paper*, so
   * the field says *Size* (U.33), and each way up is drawn as well as named.
   */
  headed?: boolean;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const ids = useId();
  const { paper, orientation } = value;
  const optionFor = (name: PaperName, way: Orientation) =>
    options?.find((option) => option.paper === name && option.orientation === way);
  const paperLabel = (name: PaperName): string => {
    if (options === undefined) return name;
    const option = optionFor(name, orientation);
    return option === undefined
      ? t('projectBar.paperPopover.limited', { paper: name })
      : t('projectBar.paperPopover.option', { paper: name, count: option.plan.sheets.length });
  };

  return (
    <>
      <div className="field">
        <span className="field-label">{t(headed ? 'editor.size' : 'sheets.paper')}</span>
        <Select
          testId={`${testPrefix}paper`}
          label={t('sheets.paper')}
          value={paper}
          options={PAPER_NAMES.map((name) => ({
            value: name,
            disabled: options !== undefined && optionFor(name, orientation) === undefined,
            label: paperLabel(name),
          }))}
          onChange={(name) => onChange({ paper: name, orientation })}
        />
      </div>
      <div className="field" role="group" aria-labelledby={`${ids}orientation`}>
        <span className="field-label" id={`${ids}orientation`}>
          {t('projectBar.paperPopover.orientation')}
        </span>
        <span className="segmented">
          {ORIENTATIONS.map((way) => {
            const option = optionFor(paper, way);
            return (
              <Tooltip
                key={way}
                text={option === undefined ? null : describeChoice(option.plan, i18n)}
              >
                <button
                  type="button"
                  className={orientation === way ? 'segment active' : 'segment'}
                  data-testid={`${testPrefix}paper-${way}`}
                  aria-pressed={orientation === way}
                  disabled={options !== undefined && option === undefined}
                  onClick={() => onChange({ paper, orientation: way })}
                >
                  {headed && (
                    <span className={`paper-${way}`}>
                      <Icon of="paper" />
                    </span>
                  )}
                  {t(`printPreview.${way}`)}
                </button>
              </Tooltip>
            );
          })}
        </span>
      </div>
    </>
  );
}

/**
 * The project's paper, and the scale it prints at: the same in the paper
 * button's popover, Properties on the Sheets view, and Print (U.29). The paper
 * is `ProjectSettings.paper`, so a change in any of them is a change in all,
 * and one undo step. The scale is said, not asked: nothing here can change it.
 */
export function ProjectPaper({
  project,
  store,
  testPrefix = '',
  headed = false,
}: {
  project: Project;
  store: DocumentStore;
  testPrefix?: string;
  headed?: boolean;
}) {
  const { t } = useI18n();
  return (
    <>
      <PaperFields
        value={project.settings}
        options={paperOptionsFor(project)}
        onChange={({ paper, orientation }) => store.dispatch(setPageSetup(paper, orientation))}
        testPrefix={testPrefix}
        headed={headed}
      />
      <div className="field" data-testid={`${testPrefix}scale`}>
        <span className="field-label">{t('sheetsView.scale')}</span>
        <span className="field-value">
          {t('sheetsView.fullScale')}
          <Icon of="locked" size={14} />
          <span className="visually-hidden">{t('properties.locked')}</span>
        </span>
      </div>
    </>
  );
}
