import { quantise } from '@leathercad/core';
import type { HardwareItem } from '@leathercad/platform';

import { TOOL_UNIT } from '../../shared/lengths.js';
import { diameterRefusal, widthRefusal } from './fastener.js';
import { useI18n } from './i18n.js';
import { useKeysInSentences } from './keyCaps.js';
import { NumberField } from './NumberField.js';

/** A size not said yet: “not set” is cut off in a field this narrow, in most languages. */
const BLANK = '—';

interface Props {
  item: HardwareItem;
  onChange: (change: Partial<Pick<HardwareItem, 'holeMm' | 'widthMm'>>) => void;
  /** Named with its hardware, and only for a screen reader: under a column's heading. */
  inTable?: boolean;
}

/**
 * The hole a piece of the maker's hardware needs (9.3b): any size, typed, or
 * blank until they have measured theirs. No wider than the hardware itself.
 */
export function HardwareHoleField({ item, onChange, inTable = false }: Props) {
  const { t } = useI18n();
  const enter = useKeysInSentences()['enter'] ?? '';
  const { name, holeMm, widthMm } = item;
  return (
    <NumberField
      label={inTable ? t('settings.tools.holeOf', { name }) : t('toolOptions.hole')}
      hideLabel={inTable}
      value={holeMm}
      placeholder={BLANK}
      min={0.1}
      step={0.1}
      suffix={TOOL_UNIT}
      refuse={(diameterMm) =>
        diameterRefusal(diameterMm, widthMm === null ? undefined : { name, widthMm }, { t, enter })
      }
      onCommit={(next) => onChange({ holeMm: next })}
      onClear={() => onChange({ holeMm: null })}
    />
  );
}

/** How wide it is across its widest part, by the same rules. */
export function HardwareWidthField({ item, onChange, inTable = false }: Props) {
  const { t } = useI18n();
  const enter = useKeysInSentences()['enter'] ?? '';
  const { name, holeMm, widthMm } = item;
  return (
    <NumberField
      label={inTable ? t('settings.tools.widthOf', { name }) : t('fastener.width')}
      hideLabel={inTable}
      value={widthMm}
      placeholder={BLANK}
      min={0.1}
      step={0.1}
      suffix={TOOL_UNIT}
      refuse={(next) =>
        holeMm === null ? null : widthRefusal(next, quantise(holeMm / 2), { t, enter })
      }
      onCommit={(next) => onChange({ widthMm: next })}
      onClear={() => onChange({ widthMm: null })}
    />
  );
}
