import { useI18n } from './i18n.js';
import { MessageDialog } from './MessageDialog.js';
import { NAMES_SHOWN, unopenedWords, type Unopened } from './unopened.js';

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
      {/* A file told of while this is open is said as it arrives: macOS and Windows
          hand several over one at a time, and only the first opened the dialog. */}
      <div className="unopened-groups" aria-live="polite">
        {unopenedWords(files, t).map(({ names, more, said }, i) => (
          // By place, so that a reason in the plural is a new sentence, not a new group.
          <div key={i} className="left-out">
            <div
              className="unopened-names"
              {...(names.length > NAMES_SHOWN + 1 && {
                role: 'region',
                'aria-label': said,
                tabIndex: 0,
              })}
            >
              <ul className="dialog-part">
                {names.map((name, i) => (
                  <li key={i}>
                    <bdi>{name}</bdi>
                  </li>
                ))}
              </ul>
            </div>
            {more > 0 && <p>{t('unopened.more', { count: more })}</p>}
            <p>{said}</p>
          </div>
        ))}
      </div>
    </MessageDialog>
  );
}
