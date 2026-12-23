import { useI18n } from './i18n.js';
import { MessageDialog } from './MessageDialog.js';

/** Projects whose files are no longer there, and what the maker expected of them. */
export interface GoneProjects {
  /** One chosen from the recent list, or the tabs of the last session. */
  readonly from: 'recent' | 'tabs';
  readonly paths: readonly string[];
}

/**
 * A project that is no longer there, said in the app's own dialog (U.20),
 * whichever way it was asked for: the menus, a card on the start screen, or a
 * tab the last session left open.
 */
export function GoneDialog({ gone, onClose }: { gone: GoneProjects; onClose: () => void }) {
  const { t } = useI18n();
  const count = gone.paths.length;
  return (
    <MessageDialog
      title={count === 1 ? t('menu.recentGone') : t('menu.projectsGone', { count })}
      testId="recent-gone"
      onClose={onClose}
    >
      {gone.paths.map((path) => (
        <p key={path} className="dialog-part">
          {path}
        </p>
      ))}
      <p>{gone.from === 'recent' ? t('menu.recentGoneDetail') : t('menu.tabsGone', { count })}</p>
    </MessageDialog>
  );
}
