import { Dialog } from './Dialog.js';
import { useI18n } from './i18n.js';
import type { OverAnswer } from './useProjectFile.js';

/**
 * A save would replace a version of the file another program wrote since this
 * project was opened or saved (QA3): a synced folder, a second computer. That
 * version may be the one to keep, so the safe way on, *Save as…*, is the main
 * button, and focus starts on *Cancel* as in every dialog that destroys (U.27).
 */
export function OverwriteDialog({
  file,
  onAnswer,
}: {
  /** The file's name, as the status bar shows it. */
  file: string;
  onAnswer: (answer: OverAnswer) => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog
      title={t('overwrite.title', { file })}
      kind="destroys"
      alert
      message
      testId="overwrite-dialog"
      onClose={() => onAnswer('cancel')}
      cancel={{ testId: 'overwrite-cancel' }}
      secondary={
        <button
          type="button"
          className="tool danger"
          data-testid="overwrite-replace"
          onClick={() => onAnswer('over')}
        >
          {t('overwrite.replace')}
        </button>
      }
      main={{
        label: t('overwrite.saveAs'),
        testId: 'overwrite-save-as',
        onClick: () => onAnswer('elsewhere'),
      }}
    >
      <p>{t('overwrite.consequence')}</p>
    </Dialog>
  );
}
