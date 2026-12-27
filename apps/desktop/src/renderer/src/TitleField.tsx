import { useI18n } from './i18n.js';
import { editOver } from './modalKeys.js';

/**
 * What is selected, named and renamed in one place: the panel's title is the
 * field. At rest it reads as a heading; pointed at, it shows it can be typed
 * in. A text area rather than an input, because a long name wraps and is never
 * cut; Enter ends the edit, as it does in every field, rather than start a line.
 */
export function TitleField({
  label,
  value,
  onName,
  testId,
  disabled = false,
}: {
  /** Whose name it is, for a screen reader: the maker sees that it is the title. */
  label: string;
  value: string;
  onName: (name: string) => void;
  testId: string;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  return (
    <label className="title-field">
      <span className="visually-hidden">{label}</span>
      <textarea
        rows={1}
        data-testid={testId}
        value={value}
        placeholder={t('caption.unnamed')}
        disabled={disabled}
        onChange={(event) => onName(event.target.value.replace(/\s*\n\s*/g, ' '))}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          editOver(event.currentTarget);
        }}
        // Stop canvas shortcuts firing while the name has focus.
        onKeyUp={(event) => event.stopPropagation()}
      />
    </label>
  );
}
