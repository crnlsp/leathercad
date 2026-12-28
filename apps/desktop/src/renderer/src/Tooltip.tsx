import {
  cloneElement,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import { createPortal } from 'react-dom';

import { useI18n } from './i18n.js';
import { Icon } from './icons/Icon.js';
import { KeyCap, useKeyLabel } from './keyCaps.js';
import type { CommandId } from './keymap.js';
import { HOMES } from './selectList.js';
import { placeTooltip } from './tooltipPlacement.js';

/** How long a pointer rests on a control before its tooltip shows (R-10). */
const DELAY_MS = 500;

/**
 * A real tooltip: styled, delayed, and reachable from the keyboard.
 *
 * It replaces the native `title` (F.1), which is slow, unstyled, invisible to
 * keyboard users and absent on touch — and on a disabled control does not
 * appear at all, which is where the app most needed it. A button that cannot
 * act is `aria-disabled` instead (`ActionButton`), and its tooltip is why:
 * pressing it shows that at once, so no refusal is silent (X1).
 *
 * Hover waits 500 ms so sweeping across the rail does not flicker; focus shows
 * at once, because someone tabbing has asked; Escape hides it wherever focus
 * is (R-10, WCAG 1.4.13). The text — and the control's key, as a cap after it,
 * from the keymap — is the control's `aria-description` all along, so a screen
 * reader says it once, with the name; tied to the bubble, which has its words
 * only while shown, Orca said it again as they arrived. Positioned against the window rather than the
 * control, so a panel that clips its overflow cannot cut it off: one line up
 * to 360 px, measured at that before it is placed, then turned above or
 * shifted to stay inside the window (`placeTooltip`).
 */
export function Tooltip({
  text,
  keys,
  children,
}: {
  /** Null shows nothing, so a caller can pass its hint unconditionally. */
  text: string | null;
  /** The command whose key the tooltip shows, as a cap after the text. */
  keys?: CommandId;
  children: ReactElement<{
    'aria-label'?: string;
    'aria-description'?: string;
    'aria-disabled'?: boolean;
  }>;
}) {
  const keyLabel = useKeyLabel();
  const anchor = useRef<HTMLSpanElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | undefined>(undefined);
  // Where it is shown, and — over a tree row only — the element it is moved to.
  const [shown, setShown] = useState<{ at: DOMRect; out: Element | null } | null>(null);
  const at = shown?.at ?? null;

  useEffect(() => () => window.clearTimeout(timer.current), []);

  // A tooltip switched off — a menu's trigger while the menu is open — must not
  // come back with the position it had before, the moment it is switched on.
  // Reset while rendering rather than in an effect, React's pattern for state
  // that follows a prop: no extra pass, and nothing shown in between.
  if (text === null && shown !== null) setShown(null);

  // Placed by the size it has at its widest, before it is painted.
  useLayoutEffect(() => {
    const node = bubble.current;
    if (node === null || at === null) return;
    const box = node.getBoundingClientRect();
    const placed = placeTooltip(at, box, { width: window.innerWidth, height: window.innerHeight });
    node.style.left = `${String(placed.left)}px`;
    node.style.top = `${String(placed.top)}px`;
  }, [at, text]);

  // Escape hides it wherever focus is: a tooltip shown by hover has none.
  useEffect(() => {
    if (at === null) return;
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      window.clearTimeout(timer.current);
      setShown(null);
    };
    document.addEventListener('keydown', escape, true);
    return () => document.removeEventListener('keydown', escape, true);
  }, [at]);

  if (text === null) return children;

  const show = (): void => {
    const node = anchor.current;
    if (node === null) return;
    // Only while it is still asked for: pointed at, or holding keyboard focus.
    // A control whose content changes on a click — the legend's toggle (F.7) —
    // is sent a fresh pointer-enter as the old content goes, and the delayed
    // show then fired after the pointer had left.
    if (!node.matches(':hover') && node.querySelector(':focus-visible') === null) return;
    // A tooltip inside a tree row is text the row shows and its name lacks
    // (label-content-name-mismatch), so it is moved out to the dialog or
    // landmark holding the tree: still above what it was above.
    const out = node.closest('[role="treeitem"]')?.closest(HOMES) ?? null;
    setShown({ at: node.getBoundingClientRect(), out });
  };
  const hide = (): void => {
    window.clearTimeout(timer.current);
    setShown(null);
  };

  const description = keys === undefined ? text : `${text} ${keyLabel(keys)}`.trim();

  const tip = (
    <span
      ref={bubble}
      role="tooltip"
      className="tooltip"
      data-testid="tooltip"
      hidden={at === null}
    >
      {/* Only while shown: hidden text would still match text queries and be
          read as page content. */}
      {at === null ? null : (
        <>
          {text}
          {keys !== undefined && (
            <>
              {' '}
              <KeyCap command={keys} />
            </>
          )}
        </>
      )}
    </span>
  );

  return (
    <span
      ref={anchor}
      className="tooltip-anchor"
      onPointerEnter={() => {
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(show, DELAY_MS);
      }}
      onPointerLeave={hide}
      // Keyboard focus only: a mouse click also focuses the button, and a tip
      // that springs up under the pointer on every click is noise.
      onFocus={(event) => {
        if (event.target.matches(':focus-visible')) show();
      }}
      onBlur={hide}
      onClick={() => {
        // Pressed, and refused: why, without the wait.
        if (children.props['aria-disabled'] === true) show();
      }}
    >
      {/* An icon's tooltip that repeats its name describes nothing more. */}
      {description === children.props['aria-label']
        ? children
        : cloneElement(children, { 'aria-description': description })}
      {shown === null || shown.out === null ? tip : createPortal(tip, shown.out)}
    </span>
  );
}

/**
 * A (?) beside a label, holding what the label's control does in its tooltip
 * rather than in a paragraph under it: the explanation is there when asked
 * for and the panel stays short. A button, so the keyboard reaches it too.
 * It sits beside a `<label>`, never inside one, or its name would join the
 * control's.
 */
export function HelpTip({ text, testId }: { text: string; testId?: string }) {
  const { t } = useI18n();
  return (
    <Tooltip text={text}>
      <button type="button" className="help-tip" data-testid={testId} aria-label={t('panels.help')}>
        <Icon of="help" size={14} />
      </button>
    </Tooltip>
  );
}
