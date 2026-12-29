import { punchRadius, type Fastener, type PunchedFeature } from '@leathercad/domain';
import { useRef, useState, type ReactNode } from 'react';

import { TOOL_UNIT, toolSize, typed } from '../../../shared/lengths.js';
import { saidOf, widthRefusal } from '../fastener.js';
import { useI18n } from '../i18n.js';
import { useKeysInSentences } from '../keyCaps.js';
import { restOnCellOf } from '../modalKeys.js';
import { NameField } from '../NameField.js';
import { NumberField } from '../NumberField.js';
import { pressOf } from '../PanelFold.js';
import { Quantity } from '../Quantity.js';

/** Each thing the hardware can still lack, in words. */
const LACKS = {
  name: 'fastener.needsName',
  width: 'fastener.needsWidth',
  wider: 'fastener.holeWider',
} as const;

/**
 * The hardware a hole, or each hole of a row, is for (9.3a): the maker's name
 * for it, and how wide it is across its widest part.
 *
 * The two are one fact, so the first typed waits here for the other, saying
 * so, rather than going into the document with a width nobody measured.
 */
export function FastenerFields({
  hole,
  onChange,
  onKeep,
  children,
}: {
  hole: PunchedFeature;
  onChange: (fastener: Fastener | undefined) => void;
  /** Keeps it in the maker's list (9.3b), once it covers its hole; null when it is there already. */
  onKeep: (() => void) | null;
  /** What else is said of its hardware, above the way to take it off. */
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const keys = useKeysInSentences();
  const [waiting, setWaiting] = useState<Partial<Fastener>>({});
  const nameInput = useRef<HTMLInputElement>(null);
  const { fastener } = hole;
  const radiusMm = punchRadius(hole);
  const { said, lacks } = saidOf(fastener, waiting, radiusMm);

  const say = (change: Partial<Fastener>): void => {
    const next = { ...said, ...change };
    const { name, widthMm } = next;
    const whole = name !== undefined && widthMm !== undefined;
    setWaiting(whole ? {} : next);
    if (whole) onChange({ ...next, name, widthMm });
  };

  return (
    <>
      <NameField
        label={t('fastener.name')}
        value={said.name ?? ''}
        placeholder={t('editor.notSet')}
        testId="fastener-name"
        inputRef={nameInput}
        onName={(name) => say({ name })}
      />
      <NumberField
        label={t('fastener.width')}
        value={said.widthMm ?? null}
        placeholder={t('editor.notSet')}
        min={0.01}
        // Sold and measured in millimetres, as its punch is.
        suffix={TOOL_UNIT}
        refuse={(widthMm) =>
          radiusMm === null
            ? null
            : widthRefusal(widthMm, radiusMm, { t, enter: keys['enter'] ?? '' })
        }
        onCommit={(widthMm) => say({ widthMm })}
      />
      {lacks !== null && (
        <p className="panel-note" data-testid="fastener-waiting">
          {t(LACKS[lacks])}
        </p>
      )}
      {fastener !== undefined && (
        <p className="panel-note" data-testid="fastener-note">
          {t('fastener.note')}
        </p>
      )}
      {children}
      {fastener !== undefined && lacks === null && onKeep !== null && (
        <button
          type="button"
          className="tool"
          data-testid="keep-hardware"
          onClick={(event) => {
            // The button goes once it is kept.
            if (pressOf(event) === 'keyboard') restOnCellOf(nameInput.current);
            onKeep();
          }}
        >
          {t('fastener.keep')}
        </button>
      )}
      {fastener !== undefined && (
        <button
          type="button"
          className="tool"
          data-testid="remove-fastener"
          onClick={(event) => {
            // The button goes with the hardware.
            if (pressOf(event) === 'keyboard') restOnCellOf(nameInput.current);
            setWaiting({});
            onChange(undefined);
          }}
        >
          {t('fastener.remove')}
        </button>
      )}
    </>
  );
}

/** What a counterpart is for: its original's, so read here and changed there (ADR 0012). */
export function HardwareReading({ original }: { original: PunchedFeature }) {
  const { t, length } = useI18n();
  const { fastener } = original;
  return (
    <>
      {original.kind === 'hardware-hole' && (
        <div className="readout" data-testid="hardware-reading-type">
          <span>{t('toolOptions.for')}</span>
          <b className="readout-words">{t(`hardware.${original.hardwareType}`)}</b>
        </div>
      )}
      {fastener !== undefined && (
        <>
          <div className="readout" data-testid="hardware-reading-name">
            <span>{t('fastener.name')}</span>
            <b className="readout-words">{fastener.name}</b>
          </div>
          <div className="readout" data-testid="hardware-reading-width">
            <span>{t('fastener.width')}</span>
            <b>
              <Quantity of={length(toolSize(typed(fastener.widthMm)))} />
            </b>
          </div>
        </>
      )}
      {original.kind === 'hardware-hole' && original.countedElsewhere === true && (
        <div className="readout wide" data-testid="hardware-reading-counted">
          <span>{t('fastener.countedElsewhere')}</span>
          <b className="readout-words">{t('actions.yes')}</b>
        </div>
      )}
    </>
  );
}
