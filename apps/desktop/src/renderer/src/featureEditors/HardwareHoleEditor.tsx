import type { HardwareHole } from '@leathercad/domain';

import { CheckField } from '../CheckField.js';
import { useI18n } from '../i18n.js';
import { HARDWARE_TYPES } from '../punches.js';
import { Select } from '../Select.js';

/**
 * What the hole is for. The hardware itself (9.3a) is `FastenerFields`, after
 * the hole's own size.
 *
 * Centre and diameter are not here on purpose: the hole's geometry is a circle
 * shape, so `CircleEditor` already edits them — and already halves the typed
 * diameter before quantising, which is the rule the tool follows too. This
 * panel adds only what the circle cannot say.
 */
export function HardwareHoleEditor({
  feature,
  onType,
}: {
  feature: HardwareHole;
  onType: (type: HardwareHole['hardwareType']) => void;
}) {
  const { t } = useI18n();
  return (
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
  );
}

/**
 * Whether its hardware is counted with another hole (9.38): the maker's word
 * that one snap goes through both, since the app does not guess it from where
 * two pieces lie. Only the list to buy from reads it.
 */
export function CountedElsewhereField({
  hole,
  onChange,
}: {
  hole: HardwareHole;
  onChange: (elsewhere: boolean) => void;
}) {
  const { t } = useI18n();
  return (
    <CheckField
      label={t('fastener.countedElsewhere')}
      hint={t('fastener.countedElsewhereNote')}
      testId="counted-elsewhere"
      wide
      checked={hole.countedElsewhere === true}
      onChange={onChange}
    />
  );
}
