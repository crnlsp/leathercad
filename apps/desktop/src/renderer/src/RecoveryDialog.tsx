import { Dialog } from './Dialog.js';
import { useI18n } from './i18n.js';

/**
 * Offers back the work a crash interrupted (slice 5.3b).
 *
 * Both answers are safe. *Recover* opens the copy untitled and unsaved, so it
 * can never be saved over the file it came from; *Not now* keeps the copy on
 * disk until LeatherCAD next closes cleanly. Focus starts on *Recover*, and
 * Escape is *Not now*. Work that was refused, with the `error` that says why,
 * can only be left: its copy stays, whatever the maker does (Q55).
 */
export function RecoveryDialog({
  projectName,
  savedAt,
  error,
  onRecover,
  onDecline,
}: {
  /** Null when the copy was refused before its name could be read. */
  projectName: string | null;
  savedAt: string;
  error: string | null;
  onRecover: () => void;
  onDecline: () => void;
}) {
  const { t, locale } = useI18n();
  const name = projectName?.trim() === '' ? t('app.untitled') : projectName?.trim();
  // In the interface's language, and the system's regional form of it.
  const when = new Date(savedAt).toLocaleString(locale);
  return (
    <Dialog
      title={t('recovery.title')}
      kind="acts"
      alert
      message
      testId="recovery-dialog"
      onClose={onDecline}
      cancel={{ label: t('recovery.decline'), testId: 'recovery-decline' }}
      main={{
        label: t('recovery.recover'),
        testId: 'recovery-recover',
        disabled: error !== null,
        onClick: onRecover,
      }}
    >
      <p>
        {name === undefined
          ? t('recovery.refusedUnnamed', { when })
          : t(error === null ? 'recovery.detail' : 'recovery.refused', { name, when })}
      </p>
      {error !== null && (
        <p role="alert" className="status-error">
          {error}
        </p>
      )}
    </Dialog>
  );
}
