import { useId } from 'react';

import { useI18n } from './i18n.js';
import { Tooltip } from './Tooltip.js';

/**
 * A yes or no, read like every other field: its name over its answer. The box
 * and its word are one answer, and the whole cell turns it.
 */
export function CheckField({
  label,
  hint = null,
  checked,
  onChange,
  testId,
}: {
  label: string;
  /** What saying yes means. */
  hint?: string | null;
  checked: boolean;
  onChange: (checked: boolean) => void;
  testId: string;
}) {
  const { t } = useI18n();
  const id = useId();
  return (
    // A div, not a label: the tooltip's bubble inside would join the box's name.
    <div className="field field-check">
      <span className="field-label">
        <label htmlFor={id}>{label}</label>
      </span>
      <span className="field-input">
        <Tooltip text={hint}>
          <input
            id={id}
            type="checkbox"
            data-testid={testId}
            checked={checked}
            onChange={(event) => onChange(event.target.checked)}
          />
        </Tooltip>
        <span aria-hidden="true">{t(checked ? 'actions.yes' : 'actions.no')}</span>
      </span>
    </div>
  );
}
