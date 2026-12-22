import { COORDINATE_LIMIT_MM, approxZero } from '@leathercad/core';
import { useId, useMemo, useState } from 'react';
import {
  arrangeFeatures,
  arrangementRefusal,
  moveFeaturesBy,
  moveRefusal,
  placeFeatures,
  selectionBox,
  type DocumentStore,
  type ArrangeAxis,
  type ArrangeMode,
} from '@leathercad/document';
import type { Project } from '@leathercad/domain';

import { beyondLimitRefusal, farthestMove } from './fieldText.js';
import { written } from '../../shared/lengths.js';
import { useI18n } from './i18n.js';
import { ARRANGE_ICON } from './icons/arrange.js';
import { Icon } from './icons/Icon.js';
import { useKeysInSentences } from './keyCaps.js';
import { NumberField } from './NumberField.js';
import { describeProblem } from './problemText.js';
import { HelpTip, Tooltip } from './Tooltip.js';

const AXES: readonly ArrangeAxis[] = ['x', 'y'];
const MODES: readonly ArrangeMode[] = ['min', 'centre', 'max', 'distribute'];

export function ArrangePanel({
  store,
  project,
  ids,
}: {
  store: DocumentStore;
  project: Project;
  ids: readonly string[];
}) {
  const { t } = useI18n();
  const reasonId = useId();
  // The eight checks cost a few milliseconds on a large selection, and a drag
  // makes a new project on every pointer move. Nothing here can be pressed
  // mid-gesture, so they are asked again only once it settles — the same hold
  // the project bar's counts keep.
  const key = ids.join(' ');
  const [checked, setChecked] = useState({ project, key, ids });
  if (!store.inTransaction && (checked.project !== project || checked.key !== key))
    setChecked({ project, key, ids });
  const refusals = useMemo(
    () =>
      new Map(
        AXES.flatMap((axis) =>
          MODES.map((mode) => [
            `${axis}-${mode}`,
            arrangementRefusal(checked.project, checked.ids, axis, mode),
          ]),
        ),
      ),
    [checked],
  );
  return (
    <section className="panel-section" data-testid="arrange-panel">
      <h3 className="panel-heading">
        {t('arrange.title')}
        <HelpTip text={t('arrange.help')} />
      </h3>
      <PositionFields store={store} project={project} ids={ids} />
      {AXES.map((axis) => {
        const reasons = MODES.map((mode) => {
          const refusal = refusals.get(`${axis}-${mode}`) ?? null;
          return refusal === null
            ? null
            : refusal.kind === 'transform'
              ? describeProblem(refusal.problem, t)
              : refusal.kind === 'count'
                ? t('arrange.reason.count', { count: refusal.minimum })
                : t(`arrange.reason.${refusal.kind}`);
        });
        // A reason shared by the row — too few pieces, say — is said once,
        // beneath it, as ReasonedRow says Flip's and Mirror's.
        const sentences = [...new Set(reasons.filter((reason) => reason !== null))];
        const idFor = (reason: string) =>
          `${reasonId}-${axis}-${String(sentences.indexOf(reason))}`;
        return (
          <div key={axis} className="reasoned-row arrange-row">
            <div className="toolbar" role="group" aria-label={t(`arrange.row.${axis}`)}>
              <span className="field-label" aria-hidden="true">
                {t(`arrange.row.${axis}`)}
              </span>
              {MODES.map((mode, index) => {
                const reason = reasons[index] ?? null;
                const name = t(`arrange.${axis}.${mode}`);
                return (
                  <Tooltip key={mode} text={reason === null ? name : null}>
                    <button
                      type="button"
                      className="tool icon-only"
                      data-testid={`arrange-${axis}-${mode}`}
                      aria-label={name}
                      disabled={reason !== null}
                      aria-describedby={reason === null ? undefined : idFor(reason)}
                      onClick={() => store.dispatch(arrangeFeatures(ids, axis, mode))}
                    >
                      <Icon of={ARRANGE_ICON[axis][mode]} />
                    </button>
                  </Tooltip>
                );
              })}
            </div>
            {sentences.map((sentence) => (
              <p key={sentence} id={idFor(sentence)} className="reason">
                {sentence}
              </p>
            ))}
          </div>
        );
      })}
    </section>
  );
}

/**
 * Where the selection is, typed (3.15, smart-guides spec §4): its box's X and
 * Y, named Left and Bottom for the edge each is — as the rulers read them, Y up
 * — and Move by, a distance right and up, so −12 goes left. The one place a
 * shape is placed by typing: its editor shows no X and Y of its own, which
 * for a circle were its centre where these are its box (QA U9).
 *
 * Two groups rather than one field taking a `+`, because −12 is as much a
 * place as a move. Each is one command and one undo step; the fields take the
 * sums and units every length field takes, and quantise them (U.15).
 */
export function PositionFields({
  store,
  project,
  ids,
}: {
  store: DocumentStore;
  project: Project;
  ids: readonly string[];
}) {
  const { t } = useI18n();
  const keys = useKeysInSentences();
  const reasonId = useId();
  const farReasonId = useId();
  // What is typed to move by is the field's own until Move uses it, and stays
  // there after, so a second Move goes as far again.
  const [by, setBy] = useState({ x: 0, y: 0 });
  const box = selectionBox(project, ids);
  if (box === null) return null;
  const refusal = moveRefusal(project, ids);
  const describedBy = refusal === null ? undefined : reasonId;
  const words = { t, enter: keys['enter'] ?? '' };
  const span = { x: [box.minX, box.maxX], y: [box.minY, box.maxY] } as const;
  /** A move along `axis` that stays within what a project holds, or what does (QA F2). */
  const farthest = (axis: ArrangeAxis, deltaMm: number): number | null =>
    farthestMove(span[axis][0], span[axis][1], deltaMm);
  const refuseMove = (axis: ArrangeAxis) => (deltaMm: number) => {
    const use = farthest(axis, deltaMm);
    return use === null ? null : beyondLimitRefusal(use, words);
  };
  const refusePlace = (axis: ArrangeAxis) => (mm: number) => {
    const use = farthest(axis, mm - span[axis][0]);
    return use === null ? null : beyondLimitRefusal(span[axis][0] + use, words);
  };
  // A second Move goes as far again, which may be too far.
  const tooFar = farthest('x', by.x) !== null || farthest('y', by.y) !== null;
  return (
    <div className="position-fields" data-testid="position-fields">
      {refusal !== null && (
        <p id={reasonId} className="reason" data-testid="position-reason">
          {describeProblem(refusal, t)}
        </p>
      )}
      <fieldset className="field-group" disabled={refusal !== null} aria-describedby={describedBy}>
        <legend className="panel-heading small">{t('arrange.position')}</legend>
        <div className="field-pair">
          <NumberField
            label={t('arrange.left')}
            value={box.minX}
            refuse={refusePlace('x')}
            onCommit={(x) => store.dispatch(placeFeatures(ids, 'x', x))}
          />
          <NumberField
            label={t('arrange.bottom')}
            value={box.minY}
            refuse={refusePlace('y')}
            onCommit={(y) => store.dispatch(placeFeatures(ids, 'y', y))}
          />
        </div>
      </fieldset>
      <fieldset className="field-group" disabled={refusal !== null} aria-describedby={describedBy}>
        <legend className="panel-heading small">{t('arrange.moveBy')}</legend>
        <div className="field-pair">
          <NumberField
            label={t('arrange.right')}
            value={by.x}
            refuse={refuseMove('x')}
            onCommit={(x) => setBy({ ...by, x })}
          />
          <NumberField
            label={t('arrange.up')}
            value={by.y}
            refuse={refuseMove('y')}
            onCommit={(y) => setBy({ ...by, y })}
          />
        </div>
        <button
          className="tool"
          data-testid="move-by"
          disabled={(approxZero(by.x) && approxZero(by.y)) || tooFar}
          aria-describedby={tooFar ? farReasonId : undefined}
          onClick={() => store.dispatch(moveFeaturesBy(ids, by))}
        >
          {t('arrange.move')}
        </button>
        {tooFar && (
          <p id={farReasonId} className="reason" data-testid="move-by-reason">
            {t('arrange.moveBeyondLimit', { limit: written(COORDINATE_LIMIT_MM) })}
          </p>
        )}
      </fieldset>
    </div>
  );
}
