import type { FeatureId, FoldHardware, Project } from '@leathercad/domain';
import { useRef, useState, type ReactNode } from 'react';

import { TOOL_UNIT, reading, toolSize, typed } from '../../../shared/lengths.js';
import { leatherWidthAt, sayingOfRing } from '../foldRing.js';
import { useI18n } from '../i18n.js';
import { restOnCellOf } from '../modalKeys.js';
import { NameField } from '../NameField.js';
import { NumberField } from '../NumberField.js';
import { pressOf } from '../PanelFold.js';
import { Quantity } from '../Quantity.js';
import { HelpTip } from '../Tooltip.js';

/**
 * The ring or buckle a fold goes round (9.39): the maker's name for it, how wide
 * it is inside, and how thick its wire is. Its sizes are asked for once it has a
 * name, since most folds go round nothing.
 */
export function FoldHardwareFields({
  holds,
  leather,
  onChange,
}: {
  holds: FoldHardware | undefined;
  /** How wide the leather is there (`LeatherThere`), beside the ring's sizes. */
  leather: ReactNode;
  onChange: (holds: FoldHardware | undefined) => void;
}) {
  const { t } = useI18n();
  const [waiting, setWaiting] = useState<Partial<FoldHardware>>({});
  const said = holds ?? waiting;
  const nameInput = useRef<HTMLInputElement>(null);
  /** Enter said its first name: the sizes are asked for next, once they are there. */
  const isInsideNext = useRef(false);

  const say = (change: Partial<FoldHardware>): void => {
    const next = sayingOfRing(said, change);
    setWaiting(next.whole === null ? next.said : {});
    if (next.whole !== null) onChange(next.whole);
  };

  return (
    <>
      <NameField
        label={t('ring.goesRound')}
        value={said.name ?? ''}
        placeholder={t('ring.example')}
        testId="ring-name"
        inputRef={nameInput}
        onName={(name, isEntered) => {
          isInsideNext.current = isEntered && said.name === undefined;
          say({ name });
        }}
      />
      {said.name !== undefined && (
        <>
          {/* Sold and measured in millimetres, as hardware is. */}
          <NumberField
            label={t('ring.inside')}
            value={said.insideMm ?? null}
            placeholder={t('editor.notSet')}
            min={0.01}
            suffix={TOOL_UNIT}
            inputRef={(input) => {
              if (input === null || !isInsideNext.current) return;
              isInsideNext.current = false;
              input.focus();
            }}
            onCommit={(insideMm) => say({ insideMm })}
          />
          <NumberField
            label={t('ring.thickness')}
            value={said.thicknessMm ?? null}
            placeholder={t('editor.notSet')}
            min={0.01}
            step={0.5}
            suffix={TOOL_UNIT}
            onCommit={(thicknessMm) => say({ thicknessMm })}
          />
          {leather}
        </>
      )}
      {holds === undefined && said.name !== undefined && (
        <p className="panel-note" data-testid="ring-waiting">
          {t('ring.needsSizes')}
        </p>
      )}
      {said.name !== undefined && (
        <div className="action-row">
          <button
            type="button"
            className="tool"
            data-testid="remove-ring"
            onClick={(event) => {
              // The button goes with the ring.
              if (pressOf(event) === 'keyboard') restOnCellOf(nameInput.current);
              setWaiting({});
              if (holds !== undefined) onChange(undefined);
            }}
          >
            {t('fastener.remove')}
          </button>
        </div>
      )}
    </>
  );
}

/** What a mirrored fold goes round: its original's, so read here and changed there (ADR 0012). */
export function FoldHardwareReading({
  holds,
  leather,
}: {
  holds: FoldHardware;
  leather: ReactNode;
}) {
  const { t, length } = useI18n();
  return (
    <>
      <div className="readout" data-testid="ring-reading-name">
        <span>{t('ring.goesRound')}</span>
        <b className="readout-words">{holds.name}</b>
      </div>
      {(['insideMm', 'thicknessMm'] as const).map((size) => (
        <div key={size} className="readout" data-testid={`ring-reading-${size}`}>
          <span>{t(size === 'insideMm' ? 'ring.inside' : 'ring.thickness')}</span>
          <b>
            <Quantity of={length(toolSize(typed(holds[size])))} />
          </b>
        </div>
      ))}
      {leather}
    </>
  );
}

/**
 * The leather's width at the fold, in the ring's unit, so the two are read
 * against each other. Read here and no sooner: on a long outline it takes
 * milliseconds, and most folds go round nothing.
 */
export function LeatherThere({ project, foldId }: { project: Project; foldId: FeatureId }) {
  const { t, length } = useI18n();
  const leatherMm = leatherWidthAt(project, foldId);
  return (
    <div className="readout" data-testid="ring-leather">
      <span>
        {t('ring.leather')}{' '}
        <HelpTip text={t(leatherMm === null ? 'ring.notMeasuredNote' : 'ring.leatherNote')} />
      </span>
      {leatherMm === null ? (
        <b className="readout-words">{t('ring.notMeasured')}</b>
      ) : (
        <b>
          <Quantity of={length(toolSize(reading(leatherMm)))} />
        </b>
      )}
    </div>
  );
}
