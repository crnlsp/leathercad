import type { Fastener, HardwareHole } from '@leathercad/domain';

import { useI18n } from '../i18n.js';
import { HARDWARE_TYPES } from '../punches.js';
import { Select } from '../Select.js';
import { FastenerFields } from './FastenerFields.js';

/**
 * What the hole is for: its type, and the hardware itself (9.3a).
 *
 * Centre and diameter are not here on purpose: the hole's geometry is a circle
 * shape, so `CircleEditor` already edits them — and already halves the typed
 * diameter before quantising, which is the rule the tool follows too. This
 * panel adds only what the circle cannot say.
 */
export function HardwareHoleEditor({
  feature,
  onType,
  onFastener,
}: {
  feature: HardwareHole;
  onType: (type: HardwareHole['hardwareType']) => void;
  onFastener: (fastener: Fastener | undefined) => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <div className="field">
        <span className="field-label">{t('toolOptions.for')}</span>
        <Select
          testId="hardware-hole-type"
          label={t('toolOptions.for')}
          value={feature.hardwareType}
          options={HARDWARE_TYPES.map((type) => ({ value: type, label: t(`hardware.${type}`) }))}
          onChange={onType}
        />
      </div>
      <FastenerFields key={feature.id} hole={feature} onChange={onFastener} />
    </>
  );
}
