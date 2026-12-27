import type { Problem } from '@leathercad/domain';
import { useId, type ReactNode } from 'react';

import { useI18n } from './i18n.js';
import { describeProblem } from './problemText.js';
import { Tooltip } from './Tooltip.js';

interface ActionProps {
  readonly children: ReactNode;
  /** Its name, when its face has no words: an icon. */
  readonly label?: string | undefined;
  /** What it does, shown in a tooltip while it can. */
  readonly hint?: string | undefined;
  readonly onClick: () => void;
  /** Pointed at — hovered or focused — and left again: what previews a fix (9.17). */
  readonly onPoint?: ((pointing: boolean) => void) | undefined;
  readonly testId: string;
  readonly variant?: 'secondary' | 'quiet' | 'destructive' | undefined;
}

export interface ReasonedButtonProps extends ActionProps {
  /** Why it cannot act, from the same query the command checks. Null = enabled. */
  readonly reason: Problem | null;
}

const LOOK = { secondary: 'tool', quiet: 'tool quiet', destructive: 'tool danger' } as const;

/**
 * A button that, when it cannot act, **says why** the moment it is asked.
 *
 * X1 says no refusal is silent, and the domain honours it: `flipRefusal`,
 * `mirrorRefusal`, `foldMirrorRefusal`, `allowanceRefusal` and `lockRefusal`
 * each return a `Problem`. A native `title` on a disabled button lost that
 * sentence — a disabled control takes no pointer and no focus. Printing it
 * under the button kept it, and filled Properties with paragraphs nobody read
 * about things nobody had asked for. So the button is refused, not disabled:
 * dimmed and inert, but still pointed at, tabbed to and pressed, and its reason
 * is its tooltip — at once on focus or a press — and its description to a
 * screen reader all along.
 *
 * The reason is the catalogue's own sentence, never a second wording.
 */
export function ActionButton({
  children,
  label,
  reason,
  hint,
  onClick,
  onPoint,
  testId,
  variant = 'secondary',
}: ActionProps & {
  /** Why it cannot act, in words. Null = enabled. */
  readonly reason: string | null;
}) {
  return (
    <Tooltip text={reason ?? hint ?? null}>
      <button
        type="button"
        className={LOOK[variant]}
        data-testid={testId}
        aria-label={label}
        aria-disabled={reason !== null || undefined}
        onClick={reason === null ? onClick : undefined}
        onPointerEnter={onPoint && (() => onPoint(true))}
        onPointerLeave={onPoint && (() => onPoint(false))}
        onFocus={onPoint && (() => onPoint(true))}
        onBlur={onPoint && (() => onPoint(false))}
      >
        {children}
      </button>
    </Tooltip>
  );
}

/** An `ActionButton` whose reason is a problem, said in the catalogue's words. */
export function ReasonedButton({ reason, ...props }: ReasonedButtonProps) {
  const { t } = useI18n();
  return <ActionButton {...props} reason={reason === null ? null : describeProblem(reason, t)} />;
}

/**
 * Buttons that do one thing several ways — Flip, Mirrored copy, Align — as one
 * control with a name: over them where each is an icon, beside them where each
 * is a word that finishes it, *Flip · Left–right*.
 */
export function ActionSet({
  label,
  worded = false,
  children,
}: {
  label: string;
  worded?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className={worded ? 'action-set worded' : 'action-set'} role="group" aria-labelledby={id}>
      <span className="field-label" id={id}>
        {label}
      </span>
      <div className="action-set-buttons">{children}</div>
    </div>
  );
}
