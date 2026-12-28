import type { PunchedFeature } from '@leathercad/domain';
import type { HardwareItem } from '@leathercad/platform';

import { useI18n } from '../i18n.js';
import { hardwareOf, isSized } from '../myHardware.js';
import { Select } from '../Select.js';

/** The list's value for a hole that is none of it as it stands: no entry's id is blank. */
const NOT_LISTED = '';

/**
 * The maker's hardware, for a hole already punched (9.3b): choosing one sets
 * the hole, what it is for and how wide that is, together. What still wants a
 * size cannot be a hole's yet, and says so in the list.
 */
export function FromMyHardware({
  hole,
  items,
  onChoose,
}: {
  hole: PunchedFeature;
  items: readonly HardwareItem[];
  onChoose: (item: HardwareItem) => void;
}) {
  const { t } = useI18n();
  if (items.length === 0) return null;
  const current = hardwareOf(items, hole);
  return (
    <div className="field">
      <span className="field-label">{t('fastener.mine')}</span>
      <Select
        testId="from-my-hardware"
        label={t('fastener.mine')}
        value={current?.id ?? NOT_LISTED}
        options={[
          ...(current === undefined ? [{ value: NOT_LISTED, label: t('fastener.notListed') }] : []),
          ...items.map((item) => ({
            value: item.id,
            label: isSized(item) ? item.name : t('fastener.unsized', { name: item.name }),
            disabled: !isSized(item),
          })),
        ]}
        onChange={(id) => {
          const item = items.find((each) => each.id === id);
          if (item !== undefined) onChoose(item);
        }}
      />
    </div>
  );
}
