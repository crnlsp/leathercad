import type { HardwareItem } from '@leathercad/platform';
import { useEffect, useRef } from 'react';

import { HardwareHoleField, HardwareWidthField } from './HardwareSizes.js';
import { useI18n } from './i18n.js';
import { Icon } from './icons/Icon.js';
import { MenuButton } from './Menu.js';
import { withChange } from './myHardware.js';
import { NameField } from './NameField.js';
import { HARDWARE_TYPES } from './punches.js';
import { Select } from './Select.js';
import { HelpTip } from './Tooltip.js';

/**
 * The maker's snaps, rivets and screws, in Settings › My tools (9.3b): a table,
 * as the irons are. New hardware starts with no sizes, since only the maker
 * can measure it.
 */
export function HardwareTable({
  items,
  onItems,
  nextId,
}: {
  items: readonly HardwareItem[];
  onItems: (items: readonly HardwareItem[]) => void;
  nextId: () => string;
}) {
  const { t } = useI18n();
  const names = useRef(new Map<string, HTMLInputElement>());
  const editName = (id: string): boolean => {
    const input = names.current.get(id);
    input?.focus();
    input?.select();
    return input !== undefined;
  };
  // New hardware's name takes the caret once its row is drawn.
  const added = useRef<string | null>(null);
  useEffect(() => {
    if (added.current !== null && editName(added.current)) added.current = null;
  }, [items]);

  const add = (): void => {
    const id = nextId();
    const name = t('settings.tools.newHardware', { number: String(items.length + 1) });
    onItems([...items, { id, name, type: 'rivet', holeMm: null, widthMm: null }]);
    added.current = id;
  };

  /** Deletes one, and leaves the focus on the menu of the one that takes its place. */
  const remove = (id: string): void => {
    const at = items.findIndex((item) => item.id === id);
    const beside = items[at + 1] ?? items[at - 1];
    onItems(items.filter((item) => item.id !== id));
    // After the menu has closed and settled focus.
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(
          beside === undefined
            ? '[data-testid="add-hardware"]'
            : `[data-testid="hardware-menu-${CSS.escape(beside.id)}"]`,
        )
        ?.focus(),
    );
  };

  return (
    <>
      <h3 className="settings-subhead">
        {t('fastener.name')}
        <HelpTip text={t('settings.tools.hardwareIntro')} />
      </h3>
      <p className="setting-note">
        {t(items.length === 0 ? 'settings.tools.noHardware' : 'settings.tools.measureYours')}
      </p>
      {items.length > 0 && (
        <table className="irons" data-testid="hardware-list">
          <thead>
            <tr>
              <th scope="col">{t('settings.tools.name')}</th>
              <th scope="col">{t('settings.tools.kind')}</th>
              <th scope="col">{t('toolOptions.hole')}</th>
              <th scope="col">{t('fastener.width')}</th>
              <th scope="col">
                <span className="visually-hidden">{t('settings.tools.actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const { id, name } = item;
              const change = (next: Partial<HardwareItem>): void =>
                onItems(withChange(items, id, next));
              return (
                <tr key={id} data-testid={`hardware-${id}`}>
                  <td>
                    <NameField
                      label={t('settings.tools.name')}
                      hideLabel
                      value={name}
                      testId={`hardware-name-${id}`}
                      inputRef={(input) => {
                        if (input === null) names.current.delete(id);
                        else names.current.set(id, input);
                      }}
                      onName={(next) => change({ name: next })}
                    />
                  </td>
                  <td className="iron-style">
                    <Select
                      testId={`hardware-kind-${id}`}
                      label={t('settings.tools.kindOf', { name })}
                      value={item.type}
                      options={HARDWARE_TYPES.map((type) => ({
                        value: type,
                        label: t(`hardware.${type}`),
                      }))}
                      onChange={(type) => change({ type })}
                    />
                  </td>
                  <td className="iron-pitch">
                    <HardwareHoleField item={item} onChange={change} inTable />
                  </td>
                  <td className="iron-pitch">
                    <HardwareWidthField item={item} onChange={change} inTable />
                  </td>
                  <td>
                    <MenuButton
                      label={t('settings.tools.ironActions', { name })}
                      testId={`hardware-menu-${id}`}
                      className="icon-toggle"
                      align="end"
                      entries={[
                        {
                          kind: 'item',
                          id: `rename-hardware-${id}`,
                          label: t('settings.tools.rename'),
                          icon: 'rename',
                          // After the menu has closed and settled focus.
                          onChoose: () => requestAnimationFrame(() => editName(id)),
                        },
                        {
                          kind: 'item',
                          id: `delete-hardware-${id}`,
                          label: t('settings.tools.delete'),
                          icon: 'delete',
                          danger: true,
                          note: t('settings.tools.deleteHardwareNote'),
                          onChoose: () => remove(id),
                        },
                      ]}
                    >
                      <Icon of="more" />
                    </MenuButton>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <button type="button" className="tool add-iron" data-testid="add-hardware" onClick={add}>
        <Icon of="plus" />
        {t('settings.tools.addHardware')}
      </button>
    </>
  );
}
