import { useI18n } from './i18n.js';
import { Icon } from './icons/Icon.js';
import { MenuButton } from './Menu.js';
import { helpMenu } from './menus.js';
import { getPlatformHost } from './platformBridge.js';
import { Tooltip } from './Tooltip.js';

/**
 * The status bar's corner, on the project screen and the start screen:
 * *Report a problem* (U.36), and **?** (MS.3), the Help menu, which opens
 * upwards, since nothing is below it. Help's guide opens in the system browser
 * (9.33), and its *Report a problem…* is the button's own dialog.
 */
export function HelpButton({
  onFirstPiece,
  onShortcuts,
  onAbout,
  onReport,
}: {
  /** Brings the first piece's checklist back (9.42). */
  onFirstPiece: () => void;
  onShortcuts: () => void;
  onAbout: () => void;
  onReport: () => void;
}) {
  const { t } = useI18n();
  return (
    <span className="status-help">
      <Tooltip text={t('report.title')}>
        <button
          type="button"
          className="tool quiet icon-only"
          aria-label={t('report.title')}
          data-testid="report-open"
          onClick={onReport}
        >
          <Icon of="report" />
        </button>
      </Tooltip>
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
            firstPiece: onFirstPiece,
            shortcuts: onShortcuts,
            reportProblem: onReport,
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
