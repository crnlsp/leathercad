import { useI18n } from './i18n.js';
import { MessageDialog } from './MessageDialog.js';
import { unopenedWords, type Unopened } from './unopened.js';

/**
 * Files the maker asked for that were not opened, by name, and why: however
 * they came, and whatever opened before or after them (Q55).
 */
export function UnopenedDialog({
  files,
  onClose,
}: {
  files: readonly Unopened[];
  onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <MessageDialog
      title={t('unopened.title', { count: files.length })}
      testId="unopened"
      onClose={onClose}
    >
      {unopenedWords(files, t).map(({ names, more, said }) => (
        <div key={said} className="left-out">
          <ul className="dialog-part">
            {names.map((name, i) => (
              <li key={i}>
                <bdi>{name}</bdi>
              </li>
            ))}
          </ul>
          {more > 0 && <p>{t('unopened.more', { count: more })}</p>}
          <p>{said}</p>
        </div>
      ))}
    </MessageDialog>
  );
}
