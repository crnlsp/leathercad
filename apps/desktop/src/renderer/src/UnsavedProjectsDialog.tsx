import { Dialog } from './Dialog.js';
import { useI18n } from './i18n.js';

/**
 * Closing the window with more than one project unsaved (8.12): one question
 * about all of them, where there used to be one per tab. *Save all* saves each
 * in turn — an untitled one asks where — and stops at the first the maker backs
 * out of; *Don't save* lets them all go; *Cancel* keeps the window. *Don't
 * save* throws work away, so focus starts on *Cancel* (U.27), and Escape cancels.
 */
export function UnsavedProjectsDialog({
  names,
  onSaveAll,
  onDiscard,
  onCancel,
}: {
  /** The unsaved projects, as their tabs name them. */
  names: readonly string[];
  onSaveAll: () => void;
  onDiscard: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog
      title={t('unsavedProjects.title', { count: names.length })}
      kind="destroys"
      alert
      describedBy="unsaved-projects-consequence"
      testId="unsaved-projects-dialog"
      onClose={onCancel}
      cancel={{ testId: 'unsaved-projects-cancel' }}
      secondary={
        <button
          type="button"
          className="tool danger"
          data-testid="unsaved-projects-discard"
          onClick={onDiscard}
        >
          {t('unsaved.discard')}
        </button>
      }
      main={{
        label: t('unsavedProjects.saveAll'),
        testId: 'unsaved-projects-save',
        onClick: onSaveAll,
      }}
    >
      <ul className="unsaved-projects" data-testid="unsaved-projects">
        {names.map((name, index) => (
          <li key={`${String(index)}:${name}`}>{name}</li>
        ))}
      </ul>
      <p id="unsaved-projects-consequence">{t('unsavedProjects.consequence')}</p>
    </Dialog>
  );
}
