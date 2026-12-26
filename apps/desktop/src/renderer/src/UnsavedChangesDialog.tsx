import { Dialog } from './Dialog.js';
import { useI18n } from './i18n.js';

/**
 * What the maker was doing when they were asked; its consequence is
 * `unsaved.consequence.<action>`. `unkept` closes too, with *Keep unsaved
 * projects* on and the work not kept, and says that this is why it asks.
 */
export type DiscardingAction = 'close' | 'unkept' | 'reload';

/**
 * Asks before unsaved work is thrown away (slice 5.3a).
 *
 * One question for what used to destroy work without a word: closing the
 * window, or since 8.12 a project's tab. Opening a project and starting a new
 * one no longer replace anything — each has a tab of its own — so they ask
 * nothing. *Don't save* throws work away, so focus starts on **Cancel**, as in
 * every dialog that can (U.27), and Escape cancels.
 */
export function UnsavedChangesDialog({
  projectName,
  action,
  onSave,
  onDiscard,
  onCancel,
}: {
  projectName: string;
  action: DiscardingAction;
  onSave: () => void;
  onDiscard: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const name = projectName.trim() === '' ? t('app.untitled') : projectName.trim();
  return (
    <Dialog
      title={t('unsaved.title', { name })}
      kind="destroys"
      alert
      message
      testId="unsaved-dialog"
      onClose={onCancel}
      cancel={{ testId: 'unsaved-cancel' }}
      secondary={
        <button
          type="button"
          className="tool danger"
          data-testid="unsaved-discard"
          onClick={onDiscard}
        >
          {t('unsaved.discard')}
        </button>
      }
      main={{ label: t('actions.save'), testId: 'unsaved-save', onClick: onSave }}
    >
      <p>{t(`unsaved.consequence.${action}`)}</p>
    </Dialog>
  );
}
