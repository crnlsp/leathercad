import { COORDINATE_LIMIT_MM, approxZero } from '@leathercad/core';
import { useId, useMemo, useState } from 'react';
import {
  arrangeFeatures,
  arrangementRefusal,
  isFromEdge,
  moveFeaturesBy,
  moveRefusal,
  placeFeatures,
  selectionBox,
  type DocumentStore,
  type ArrangeAxis,
  type ArrangeMode,
} from '@leathercad/document';
import type { HardwareHole, Project } from '@leathercad/domain';

import { beyondLimitRefusal, farthestMove } from './fieldText.js';
import { written } from '../../shared/lengths.js';
import { EdgeAction, EdgeFields } from './EdgeFields.js';
import { useI18n } from './i18n.js';
import { ARRANGE_ICON } from './icons/arrange.js';
import { Icon } from './icons/Icon.js';
import { Disclosure } from './Disclosure.js';
import { useKeysInSentences } from './keyCaps.js';
import { NumberField } from './NumberField.js';
import { describeProblem } from './problemText.js';
import { SewTile } from './SewTile.js';
import { Tile, Tiles } from './Tiles.js';
import { HelpTip } from './Tooltip.js';

const AXES: readonly ArrangeAxis[] = ['x', 'y'];
const MODES: readonly ArrangeMode[] = ['min', 'centre', 'max', 'distribute'];

export function ArrangePanel({
  store,
  project,
  ids,
  onSew = null,
}: {
  store: DocumentStore;
  project: Project;
  ids: readonly string[];
  /** Sews what is selected, when two hole sets are; null when it cannot be. */
  onSew?: (() => void) | null;
}) {
  const { t } = useI18n();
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
  const why = (axis: ArrangeAxis, mode: ArrangeMode): string | null => {
    const refusal = refusals.get(`${axis}-${mode}`) ?? null;
    if (refusal === null) return null;
    if (refusal.kind === 'transform') return describeProblem(refusal.problem, t);
    return refusal.kind === 'count'
      ? t('arrange.reason.count', { count: refusal.minimum })
      : t(`arrange.reason.${refusal.kind}`);
  };
  // None of it can be moved, and Position has just said why: eight tiles that
  // each say it again are no help.
  const held =
    moveRefusal(checked.project, checked.ids) !== null &&
    [...refusals.values()].every((refusal) => refusal !== null);
  return (
    <>
      {/* First, for two hole sets: they follow their lines, so sewing them is
          the one thing here that can be done with the pair. */}
      {onSew !== null && (
        <section className="panel-group">
          <h3 className="panel-heading">{t('seams.title')}</h3>
          <Tiles>
            <SewTile onSew={onSew} both />
          </Tiles>
        </section>
      )}
      <PositionFields store={store} project={project} ids={ids} />
      {!held && (
        <section className="panel-group" data-testid="arrange-panel">
          <h3 className="panel-heading">
            {t('arrange.title')}
            <HelpTip text={t('arrange.help')} />
          </h3>
          <Tiles dense>
            {AXES.flatMap((axis) =>
              MODES.map((mode) => {
                const name = t(`arrange.${axis}.${mode}`);
                const face = t(`arrange.face.${axis}.${mode}`);
                // Whoever speaks to the app says the word on the tile, so its name has it.
                const said = name.toLocaleLowerCase().includes(face.toLocaleLowerCase());
                return (
                  <Tile
                    key={`${axis}-${mode}`}
                    testId={`arrange-${axis}-${mode}`}
                    icon={<Icon of={ARRANGE_ICON[axis][mode]} size={18} />}
                    label={said ? name : `${face}: ${name}`}
                    hint={name}
                    reason={why(axis, mode)}
                    onClick={() => store.dispatch(arrangeFeatures(ids, axis, mode))}
                  >
                    {face}
                  </Tile>
                );
              }),
            )}
          </Tiles>
        </section>
      )}
    </>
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
 * place as a move; Move by is asked for less, so it opens when it is. Each is
 * one command and one undo step; the fields take the sums and units every
 * length field takes, and quantise them (U.15).
 *
 * What cannot be moved shows where it is, to be read, and says what to move
 * instead; there is no Move by to offer it.
 *
 * A hole for hardware can be kept at its distances from an edge instead, which
 * are then its place too and stand first (9.24b).
 */
export function PositionFields({
  store,
  project,
  ids,
  hole = null,
  reasonSaid = false,
}: {
  store: DocumentStore;
  project: Project;
  ids: readonly string[];
  /** The hole for hardware this is the place of, which can be kept from an edge (9.24b). */
  hole?: HardwareHole | null;
  /** The panel already says why it cannot move, so only a screen reader hears it again. */
  reasonSaid?: boolean;
}) {
  const { t } = useI18n();
  const keys = useKeysInSentences();
  const reasonId = useId();
  const farReasonId = useId();
  // What is typed to move by is the field's own until Move uses it, and stays
  // there after, so a second Move goes as far again.
  const [by, setBy] = useState({ x: 0, y: 0 });
  const [moving, setMoving] = useState(false);
  const box = selectionBox(project, ids);
  const kept = hole !== null && isFromEdge(hole) ? hole : null;
  if (box === null) {
    // It has no place to type, and is given one by choosing another edge.
    return (
      kept !== null && (
        <section className="panel-group" data-testid="position-fields">
          <h3 className="panel-heading">{t('arrange.position')}</h3>
          <fieldset className="cells" disabled={kept.locked}>
            <legend className="visually-hidden">{t('arrange.position')}</legend>
            <EdgeFields key={kept.id} store={store} project={project} hole={kept} />
            <EdgeAction store={store} project={project} hole={kept} />
          </fieldset>
        </section>
      )
    );
  }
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
    <section className="panel-group" data-testid="position-fields">
      <div className="panel-heading">
        <h3>{t('arrange.position')}</h3>
        {refusal === null && (
          <Disclosure
            heading
            testId="move-by-toggle"
            label={t('arrange.moveBy')}
            open={moving}
            onOpen={setMoving}
          />
        )}
      </div>
      <fieldset className="cells" disabled={refusal !== null} aria-describedby={describedBy}>
        <legend className="visually-hidden">{t('arrange.position')}</legend>
        {kept !== null && <EdgeFields key={kept.id} store={store} project={project} hole={kept} />}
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
        {hole !== null && <EdgeAction store={store} project={project} hole={hole} />}
      </fieldset>
      {refusal !== null && (
        <p
          id={reasonId}
          className={reasonSaid ? 'visually-hidden' : 'reason'}
          data-testid="position-reason"
        >
          {describeProblem(refusal, t)}
        </p>
      )}
      {refusal === null && moving && (
        <fieldset className="cells">
          <legend className="visually-hidden">{t('arrange.moveBy')}</legend>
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
          <button
            type="button"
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
      )}
    </section>
  );
}
