import type { RecentFile } from '@leathercad/platform';
import type { RefObject } from 'react';

import { useI18n } from './i18n.js';
import { Icon } from './icons/Icon.js';
import { MenuButton } from './Menu.js';
import { newTabMenu, projectMenu } from './menus.js';
import type { Press } from './PanelFold.js';

/**
 * The Project menu (8.7) — new, open, save as, rename, the recent projects —
 * at the left of the tab strip since 8.12: an icon that opens it, beside the
 * tabs it acts on, where it was the project's name in the bar below. It stays
 * on the start screen, with *Save*, *Save as* and *Rename* refused.
 */
export function ProjectMenu({
  hasProject,
  recent,
  triggerRef,
  onMenuOpen,
  onNew,
  onNewFromTemplate,
  onOpen,
  onImportSvg,
  onInsertPieces,
  onSave,
  onSaveAs,
  onSaveAsTemplate,
  onRename,
  onOpenRecent,
  onSettings,
  updateAvailable,
}: {
  /** A project is open: false on the start screen. */
  hasProject: boolean;
  /** The recent projects (8.7), most recent first. */
  recent: readonly RecentFile[];
  /** The button: a keyboard's rename gives focus back to it. */
  triggerRef: RefObject<HTMLButtonElement | null>;
  /** The menu is opening: its recent projects are asked for again. */
  onMenuOpen: () => void;
  onNew: () => void;
  /** *New project from template…* (8.12): the picker. */
  onNewFromTemplate: () => void;
  onOpen: () => void;
  /** *Import SVG pattern…* (9.20). */
  onImportSvg: () => void;
  /** *Insert pieces from template…* (9.7). */
  onInsertPieces: () => void;
  /** *Save*: what Ctrl+S runs. */
  onSave: () => void;
  onSaveAs: () => void;
  /** *Save as template…* (8.12). */
  onSaveAsTemplate: () => void;
  /** *Rename…*: the active tab's name becomes a field. */
  onRename: (how: Press) => void;
  onOpenRecent: (path: string) => void;
  /** *Settings…*, the menu's last item (MS.3). */
  onSettings: () => void;
  /** A newer LeatherCAD is out (8.9): the button wears the mark and the menu says so. */
  updateAvailable: boolean;
}) {
  const { t } = useI18n();
  return (
    <MenuButton
      label={updateAvailable ? t('tabs.menuUpdate') : t('tabs.menu')}
      tooltip={t('tabs.menuTooltip')}
      testId="project-menu"
      className="tool quiet icon-only project-menu-button"
      triggerRef={triggerRef}
      entries={projectMenu(
        {
          newProject: onNew,
          newFromTemplate: onNewFromTemplate,
          open: onOpen,
          importSvg: onImportSvg,
          insertPieces: onInsertPieces,
          save: onSave,
          saveAs: onSaveAs,
          saveAsTemplate: onSaveAsTemplate,
          settings: onSettings,
          // A keyboard's choice gives focus back to the menu once the name
          // is set; the pointer's leaves it with the page (U.4).
          rename: (how) => onRename(how ?? 'keyboard'),
          openRecent: onOpenRecent,
        },
        recent,
        t,
        hasProject ? undefined : t('tabs.noProject'),
        updateAvailable,
      )}
      onOpen={onMenuOpen}
    >
      <Icon of="menu" />
      {updateAvailable && <span className="update-mark" data-testid="update-mark" />}
    </MenuButton>
  );
}

/**
 * *+* on the tab strip (8.12): a menu of a new project, *Open…*, and the
 * recent projects — a tab for something new, or for something the maker has.
 * Ctrl+N still starts a new one at once.
 */
export function NewTabMenu({
  recent,
  onMenuOpen,
  onNew,
  onNewFromTemplate,
  onOpen,
  onOpenRecent,
}: {
  recent: readonly RecentFile[];
  /** The menu is opening: its recent projects are asked for again. */
  onMenuOpen: () => void;
  onNew: () => void;
  onNewFromTemplate: () => void;
  onOpen: () => void;
  onOpenRecent: (path: string) => void;
}) {
  const { t } = useI18n();
  return (
    <MenuButton
      label={t('tabs.add')}
      tooltip={t('tabs.addTooltip')}
      testId="new-tab"
      className="tool quiet icon-only tab-new"
      entries={newTabMenu(
        {
          newProject: onNew,
          newFromTemplate: onNewFromTemplate,
          open: onOpen,
          openRecent: onOpenRecent,
        },
        recent,
        t,
      )}
      onOpen={onMenuOpen}
    >
      <Icon of="plus" size={14} />
    </MenuButton>
  );
}
