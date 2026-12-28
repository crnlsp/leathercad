import { Icon } from './icons/Icon.js';
import { KeyCap } from './keyCaps.js';
import { ReasonedButton, type ReasonedButtonProps } from './ReasonedButton.js';

/**
 * Removing what is selected, or saying why it cannot be removed —
 * alone in a footer under a rule, with its glyph and its key (R-05), and in
 * view however far the fields above it scroll. Quiet until it is pointed at,
 * when it turns red: it is the panel's last thing, not its loudest. Deleting is one step of
 * undo, and asks first when something depends on it (ADR 0009).
 */
export function DeleteFooter({
  testId,
  reason,
  onClick,
  children,
}: Pick<ReasonedButtonProps, 'testId' | 'reason' | 'onClick' | 'children'>) {
  return (
    <footer className="panel-footer">
      <ReasonedButton
        testId={testId}
        variant="destructive"
        // Over what the delete would take with it, as the command asks: a
        // locked stitch line behind this outline refuses it too, and a button
        // left enabled then did nothing (Q29).
        reason={reason}
        onClick={onClick}
      >
        <Icon of="delete" />
        {children}
        <span className="footer-key" aria-hidden>
          <KeyCap command="delete" />
        </span>
      </ReasonedButton>
    </footer>
  );
}
