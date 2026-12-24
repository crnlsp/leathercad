import { useRef, useState } from 'react';

import { Dialog } from './Dialog.js';
import { useI18n } from './i18n.js';
import { Icon } from './icons/Icon.js';
import { IS_MAC, KeyCap, useKeyLabel, useKeymap, useLayout, useShownKeys } from './keyCaps.js';
import { keyNames, searchedKeys, type CommandId } from './keymap.js';
import { isChangeable } from './rebind.js';
import { matchesFilter, narrowedTo, sheetAreas } from './shortcutSheetRows.js';
import { shortcutGroups, type Shortcut } from './shortcuts.js';

/**
 * The shortcut sheet (U.32, E12): every key to read, narrowed as the maker
 * types. It changes nothing: *Change…* goes to Settings › Keyboard shortcuts
 * at that row, the one place a key is changed (U.12).
 */
export function ShortcutSheet({
  onChange,
  onClose,
}: {
  onChange: (id: CommandId) => void;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const keymap = useKeymap();
  const shown = useShownKeys();
  const label = useKeyLabel();
  const layout = useLayout();
  const filter = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState('');

  const canChange = ({ id }: Shortcut): boolean => id !== undefined && isChangeable(id, IS_MAC);
  // What the row shows: its name, its keys as this keyboard has them, and
  // whether it has none or keeps them.
  const reads = (shortcut: Shortcut): string =>
    [
      t(shortcut.does),
      ...(shortcut.keys.length === 0
        ? [t('settings.shortcuts.unassigned')]
        : shown(shortcut).map(label)),
      ...(canChange(shortcut) ? [] : [t('settings.shortcuts.fixed')]),
    ].join(' ');
  const areas = narrowedTo(sheetAreas(shortcutGroups(keymap)), (shortcut) =>
    matchesFilter(
      reads(shortcut),
      typed,
      locale,
      (shortcut.id === undefined
        ? shortcut.keys
        : searchedKeys(shortcut.id, layout, IS_MAC, keymap)
      ).map((binding) => keyNames(binding, IS_MAC, layout, t)),
    ),
  );

  const none = areas.length === 0 ? t('shortcutSheet.none', { query: typed }) : '';

  return (
    <Dialog
      title={t('menu.keyboardShortcuts')}
      kind="asks"
      asking={filter}
      width="wide"
      testId="shortcut-sheet"
      className="shortcut-sheet"
      onClose={onClose}
      cancel={false}
    >
      <label className="search-box">
        <Icon of="search" size={14} />
        <input
          ref={filter}
          type="search"
          data-testid="shortcut-filter"
          placeholder={t('shortcutSheet.filter')}
          aria-label={t('shortcutSheet.filterLabel')}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
      </label>
      {/* Reachable by keys, to scroll it where no row left has a button. */}
      <div
        className="shortcut-sheet-list"
        role="region"
        aria-label={t('menu.keyboardShortcuts')}
        tabIndex={0}
      >
        {/* Drawn always: a live region that arrives with its words is often not read. */}
        <p className="visually-hidden" role="status" data-testid="shortcut-none">
          {none}
        </p>
        {none !== '' && (
          <p className="setting-note" aria-hidden="true">
            {none}
          </p>
        )}
        {areas.map((area) => (
          <section
            key={area.id}
            data-testid={`sheet-${area.id}`}
            aria-label={t(`shortcutSheet.area.${area.id}`)}
          >
            <h3>{t(`shortcutSheet.area.${area.id}`)}</h3>
            {area.sections.map((section) => (
              <div key={section.group ?? area.id}>
                {section.group !== null && <h4>{t(`shortcuts.group.${section.group}`)}</h4>}
                <div className="shortcut-list">
                  {section.shortcuts.map((shortcut) => {
                    const { id } = shortcut;
                    return (
                      <div
                        className="shortcut-row"
                        key={id ?? shortcut.does}
                        data-testid={id === undefined ? undefined : `sheet-shortcut-${id}`}
                      >
                        <span className="shortcut-does">{t(shortcut.does)}</span>
                        <span className="shortcut-keys">
                          {shortcut.keys.length === 0
                            ? t('settings.shortcuts.unassigned')
                            : shown(shortcut).map((binding, index) => (
                                <span key={JSON.stringify(binding)}>
                                  {index > 0 && (
                                    <span className="shortcut-or"> {t('shortcuts.or')} </span>
                                  )}
                                  <KeyCap command={binding} />
                                </span>
                              ))}
                        </span>
                        <span className="shortcut-actions">
                          {id !== undefined && canChange(shortcut) ? (
                            <button
                              type="button"
                              className="tool quiet"
                              data-testid={`sheet-change-${id}`}
                              aria-label={t('settings.shortcuts.changeLabel', {
                                command: t(shortcut.does),
                              })}
                              onClick={() => onChange(id)}
                            >
                              {t('shortcutSheet.change')}
                            </button>
                          ) : (
                            <span className="shortcut-fixed">{t('settings.shortcuts.fixed')}</span>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </section>
        ))}
      </div>
    </Dialog>
  );
}
