import { Dialog } from './Dialog.js';
import { useI18n } from './i18n.js';

/**
 * Offers back the work a crash interrupted (slice 5.3b).
 *
 * Both answers are safe. *Recover* opens the copy untitled and unsaved, so it
 * can never be saved over the file it came from; *Not now* keeps the copy on
 * disk until LeatherCAD next closes cleanly. Focus starts on *Recover*, and
 * Escape is *Not now*.
 */
export function RecoveryDialog({
  projectName,
  savedAt,
  error,
  canRecover = true,
  onRecover,
  onDecline,
}: {
  projectName: string;
  savedAt: string;
  error?: string | null;
  canRecover?: boolean;
  onRecover: () => void;
  onDecline: () => void;
}) {
  const { t, locale } = useI18n();
  const name = projectName.trim() === '' ? t('app.untitled') : projectName.trim();
  // In the interface's language, and the system's regional form of it.
  const when = new Date(savedAt).toLocaleString(locale);
  return (
    <Dialog
      title={t('recovery.title')}
      kind="acts"
      alert
      describedBy="recovery-dialog-detail"
      testId="recovery-dialog"
      onClose={onDecline}
      cancel={{ label: t('recovery.decline'), testId: 'recovery-decline' }}
      main={{
        label: t('recovery.recover'),
        testId: 'recovery-recover',
        disabled: !canRecover,
        onClick: onRecover,
      }}
    >
      <p id="recovery-dialog-detail">{t('recovery.detail', { name, when })}</p>
      {error !== null && error !== undefined && (
        <p role="alert" className="status-error">
          {error}
        </p>
      )}
    </Dialog>
  );
}
