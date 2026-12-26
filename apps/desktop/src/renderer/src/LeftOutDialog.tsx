import { useI18n } from './i18n.js';
import { leftOutWords, type LeftOut } from './leftOut.js';
import { MessageDialog } from './MessageDialog.js';

/**
 * Unsaved work a start did not open, and why: whether the next start tries
 * again, or where its copy was set aside. No copy is ever deleted for it.
 */
export function LeftOutDialog({
  left,
  onClose,
}: {
  left: readonly LeftOut[];
  onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <MessageDialog title={t('leftOut.title')} testId="left-out" onClose={onClose}>
      {left.map((each, i) => {
        const { said, at } = leftOutWords(each, t);
        return (
          <div key={i} className="left-out">
            {said.map((words) => (
              <p key={words}>{words}</p>
            ))}
            {at !== null && <p className="dialog-part">{at}</p>}
          </div>
        );
      })}
    </MessageDialog>
  );
}
