import { useI18n } from './i18n.js';
import { Icon } from './icons/Icon.js';
import { MenuButton } from './Menu.js';
import { helpMenu } from './menus.js';
import { getPlatformHost } from './platformBridge.js';

/**
 * **?** in the status bar's corner (MS.3), on the project screen and the
 * start screen: the Help menu. It opens upwards, since nothing is below it.
 * Its two links open in the system browser (9.33).
 */
export function HelpButton({
  onShortcuts,
  onAbout,
}: {
  onShortcuts: () => void;
  onAbout: () => void;
}) {
  const { t } = useI18n();
  return (
    <span className="status-help">
      <MenuButton
        label={t('projectBar.help')}
        tooltip={t('projectBar.helpTooltip')}
        testId="help-menu"
        className="tool quiet icon-only"
        align="end"
        above
        entries={helpMenu(
          {
            gettingStarted: () =>
              void getPlatformHost()
                .openGettingStarted()
                .catch(() => undefined),
            shortcuts: onShortcuts,
            reportProblem: () =>
              void getPlatformHost()
                .reportProblem()
                .catch(() => undefined),
            about: onAbout,
          },
          t,
        )}
      >
        <Icon of="help" />
      </MenuButton>
    </span>
  );
}
