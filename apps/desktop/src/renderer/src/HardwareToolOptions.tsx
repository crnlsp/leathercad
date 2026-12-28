import type { HardwareItem } from '@leathercad/platform';
import { useState } from 'react';

import { TOOL_UNIT, toolSize, typed } from '../../shared/lengths.js';
import { HardwareHoleField, HardwareWidthField } from './HardwareSizes.js';
import { useI18n } from './i18n.js';
import { withChange, type JustAHole } from './myHardware.js';
import { NumberField } from './NumberField.js';
import { HARDWARE_TYPES, PUNCH_SIZES_MM } from './punches.js';
import { Select } from './Select.js';

/** The list's value for a hole with no hardware from it: no entry's id is blank. */
const JUST_A_HOLE = '';
const OTHER_SIZE = 'other';

/** What the tool row reads and changes of the maker's hardware (9.3b). */
export interface HardwareChoosing {
  readonly items: readonly HardwareItem[];
  readonly chosenId: string | null;
  readonly onChoose: (id: string | null) => void;
  readonly onItems: (items: readonly HardwareItem[]) => void;
}

/**
 * The Hardware tool's row (9.3b): the maker's own hardware by name, with its
 * sizes beside it, or just a hole, of a punch from the drawer or any size typed.
 *
 * The sizes are the entry's own, not a copy for this once: what is typed here
 * is what the list says from then on. A hole already punched keeps its own.
 */
export function HardwareToolOptions({
  hole,
  onHole,
  choosing: { items, chosenId, onChoose, onItems },
}: {
  hole: JustAHole;
  onHole: (next: JustAHole) => void;
  choosing: HardwareChoosing;
}) {
  const { t, length } = useI18n();
  // *Other size* was asked for, though the size is still one of the drawer's.
  const [typing, setTyping] = useState(false);
  const item = items.find(({ id }) => id === chosenId);
  const isOther = typing || !PUNCH_SIZES_MM.includes(hole.diameterMm);
  const change = (next: Partial<HardwareItem>): void => {
    if (item !== undefined) onItems(withChange(items, item.id, next));
  };

  return (
    <div className="tool-options" data-testid="tool-options">
      {items.length > 0 && (
        <div className="field">
          <span className="field-label">{t('fastener.name')}</span>
          <Select
            testId="my-hardware"
            label={t('fastener.name')}
            value={item?.id ?? JUST_A_HOLE}
            options={[
              ...items.map(({ id, name }) => ({ value: id, label: name })),
              { value: JUST_A_HOLE, label: t('toolOptions.justAHole') },
            ]}
            onChange={(id) => onChoose(id === JUST_A_HOLE ? null : id)}
          />
        </div>
      )}
      {item !== undefined ? (
        // Each its own fields: a size half typed is not carried to the next.
        <div className="tool-options" key={item.id}>
          <HardwareHoleField item={item} onChange={change} />
          <HardwareWidthField item={item} onChange={change} />
        </div>
      ) : (
        <>
          <div className="field">
            <span className="field-label">{t('toolOptions.punch')}</span>
            <Select
              testId="hardware-diameter"
              label={t('toolOptions.punch')}
              value={isOther ? OTHER_SIZE : String(hole.diameterMm)}
              options={[
                ...PUNCH_SIZES_MM.map((mm) => ({
                  value: String(mm),
                  label: length(toolSize(typed(mm))),
                })),
                { value: OTHER_SIZE, label: t('toolOptions.otherSize') },
              ]}
              onChange={(chosen) => {
                setTyping(chosen === OTHER_SIZE);
                if (chosen !== OTHER_SIZE) onHole({ ...hole, diameterMm: Number(chosen) });
              }}
            />
          </div>
          {isOther && (
            <NumberField
              label={t('toolOptions.hole')}
              value={hole.diameterMm}
              min={0.1}
              step={0.1}
              suffix={TOOL_UNIT}
              onCommit={(diameterMm) => onHole({ ...hole, diameterMm })}
            />
          )}
          <div className="field">
            <span className="field-label">{t('toolOptions.for')}</span>
            <Select
              testId="hardware-type"
              label={t('toolOptions.for')}
              value={hole.hardwareType}
              options={HARDWARE_TYPES.map((type) => ({
                value: type,
                label: t(`hardware.${type}`),
              }))}
              onChange={(hardwareType) => onHole({ ...hole, hardwareType })}
            />
          </div>
        </>
      )}
    </div>
  );
}
