import { Icon } from './icons/Icon.js';

/**
 * A row that opens the fields under it, for what is asked for less often than
 * the fields around it. Closed, it says what the fields inside hold (`says`),
 * so nothing has to be opened only to be read.
 */
export function Disclosure({
  label,
  says,
  open,
  onOpen,
  testId,
}: {
  label: string;
  says?: string;
  open: boolean;
  onOpen: (open: boolean) => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      className="disclosure"
      data-testid={testId}
      aria-expanded={open}
      onClick={() => onOpen(!open)}
    >
      <span className="disclosure-label">{label}</span>
      {says !== undefined && <span className="disclosure-says">{says}</span>}
      <Icon of={open ? 'chevron-up' : 'chevron-down'} size={12} />
    </button>
  );
}
