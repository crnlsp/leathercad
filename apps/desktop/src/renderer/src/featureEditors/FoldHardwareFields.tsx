import type { FoldHardware } from '@leathercad/domain';
import { useState } from 'react';

import { TOOL_UNIT, reading, toolSize, typed } from '../../../shared/lengths.js';
import { sayingOfRing } from '../foldRing.js';
import { useI18n } from '../i18n.js';
import { NameField } from '../NameField.js';
import { NumberField } from '../NumberField.js';
import { Quantity } from '../Quantity.js';
import { HelpTip } from '../Tooltip.js';

/**
 * The ring or buckle a fold goes round (9.39): the maker's name for it, how wide
 * it is inside, and how thick its wire is. Its sizes are asked for once it has a
 * name, since most folds go round nothing.
 */
export function FoldHardwareFields({
  holds,
  leatherMm,
  onChange,
}: {
  holds: FoldHardware | undefined;
  /** How wide the leather is along the fold; null where that is not read. */
  leatherMm: number | null;
  onChange: (holds: FoldHardware | undefined) => void;
}) {
  const { t } = useI18n();
  const [waiting, setWaiting] = useState<Partial<FoldHardware>>({});
  const said = holds ?? waiting;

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
        onName={(name) => say({ name })}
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
          <LeatherThere leatherMm={leatherMm} />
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
            onClick={() => {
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
  leatherMm,
}: {
  holds: FoldHardware;
  leatherMm: number | null;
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
      <LeatherThere leatherMm={leatherMm} />
    </>
  );
}

/** The leather's width at the fold, in the ring's unit, so the two are read against each other. */
function LeatherThere({ leatherMm }: { leatherMm: number | null }) {
  const { t, length } = useI18n();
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
