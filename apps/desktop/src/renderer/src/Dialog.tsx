import {
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';

import { firstFocus, type DialogKind, type FocusStop } from './dialogFocus.js';
import { useI18n } from './i18n.js';
import { Icon } from './icons/Icon.js';
import { stopsIn } from './modalKeys.js';
import { ReportContext } from './reportContext.js';
import { Tooltip } from './Tooltip.js';

/** The three widths a dialog comes in (U.27). */
export type DialogWidth = 'narrow' | 'wide' | 'full';

/** A dialog's main action: the one at the right of its foot. */
interface DialogAction {
  readonly label: string;
  readonly onClick?: (() => void) | undefined;
  readonly testId?: string | undefined;
  readonly disabled?: boolean | undefined;
  /** It throws work away: drawn as a destructive action, in the main action's place. */
  readonly danger?: boolean | undefined;
  readonly describedBy?: string | undefined;
  /** The form in the body it submits, so Enter in that form's field takes it. */
  readonly form?: string | undefined;
}

/** Cancel, or Close where there is nothing to cancel: what Escape and the ✕ do, unless told otherwise. */
interface DialogCancel {
  readonly label?: string | undefined;
  readonly testId?: string | undefined;
  /** Its own, where it does less than closing: Print's leaves calibration (X25). */
  readonly onClick?: (() => void) | undefined;
}

/**
 * The one dialog frame (U.27): a title with ✕, a body that scrolls, and a
 * foot with the secondary actions at the left and Cancel and the main action
 * at the right. Three widths; as tall as its content, up to the window, except
 * where a stylesheet gives one a height of its own (Print, Settings).
 *
 * Escape, the ✕ and a click outside it all close it. Focus starts where its
 * `kind` says (`dialogFocus.ts`): Cancel where something is destroyed, the
 * main action elsewhere. Keys pressed in it stay in it, so a letter typed at
 * a dialog cannot switch tools behind it; Tab stays in it (`modalKeys.ts`).
 *
 * Drawn at the end of the page as it opens, so the newest is the one on top,
 * wherever in the window it was asked for (QA2-2): quitting with the report
 * open put its question under the report, where nobody saw it.
 *
 * Beside the ✕, *Report a problem* (U.36), as in the window's corner, which
 * the dialog covers: the report opens over it, and it stays as it is. Not in a
 * question about the maker's work, where a third choice would distract.
 */
export function Dialog({
  title,
  kind,
  testId,
  onClose,
  width = 'narrow',
  alert = false,
  message = false,
  className,
  main,
  cancel,
  secondary,
  asking,
  onKeyDown,
  children,
}: {
  title: ReactNode;
  kind: DialogKind;
  testId: string;
  onClose: () => void;
  width?: DialogWidth | undefined;
  /** It interrupts to ask about the maker's work: an `alertdialog`. */
  alert?: boolean | undefined;
  /** Its body is what it has to say, so it is said as the dialog opens, after its title. */
  message?: boolean | undefined;
  /** Beside `dialog`, for what is laid out inside it; never its size. */
  className?: string | undefined;
  main?: DialogAction | undefined;
  /** Cancel by default; false where the dialog has none. */
  cancel?: DialogCancel | false | undefined;
  /** At the foot's left: actions that are not the main one, and status. */
  secondary?: ReactNode | undefined;
  /** The control an `asks` dialog asks with; its body's first stop otherwise. */
  asking?: RefObject<HTMLElement | null> | undefined;
  /** The dialog's own keys, heard before Escape; one that prevents the default keeps Escape. */
  onKeyDown?: ((event: KeyboardEvent<HTMLDivElement>) => void) | undefined;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const openReport = useContext(ReportContext);
  const reports = openReport !== null && !alert && kind !== 'destroys';
  const titleId = useId();
  const bodyId = useId();
  const bodyRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  // A press that began inside and was let go outside — selecting text — is not a click outside.
  const pressedOutside = useRef(false);
  // Where the focus waits for a main action not ready as the dialog opened —
  // Print, while its printers are asked for — until the maker moves it.
  const waiting = useRef<HTMLElement | null>(null);

  // Before the dialog is painted, not after: a letter typed at it as it
  // appeared went to the ✕ and was lost, up to 90 ms on a slow Mac.
  useLayoutEffect(() => {
    const body = asking?.current ?? (bodyRef.current ? stopsIn(bodyRef.current)[0] : undefined);
    const stops: Record<FocusStop, HTMLElement | null | undefined> = {
      main: mainRef.current?.disabled === false ? mainRef.current : null,
      cancel: cancelRef.current,
      body,
      close: closeRef.current,
    };
    const available = new Set(
      (Object.keys(stops) as FocusStop[]).filter((stop) => (stops[stop] ?? null) !== null),
    );
    const first = stops[firstFocus(kind, available)];
    first?.focus();
    if (kind === 'acts' && mainRef.current?.disabled === true) waiting.current = first ?? null;
    // Once, as it opens: afterwards the focus is the maker's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A main action disabled under the focus — Print while its job goes — drops
  // the focus to the page, where Escape no longer closes the dialog (X19).
  // Cancel, or Close, is what comes next. One that becomes ready takes the
  // focus that waited for it, unless the maker has moved it.
  const mainDisabled = main?.disabled === true;
  useEffect(() => {
    const active = document.activeElement;
    // Chromium moves the focus off a disabled button only at its next frame.
    if (
      mainDisabled &&
      (active === null || active === document.body || active === mainRef.current)
    ) {
      (cancelRef.current ?? closeRef.current)?.focus();
    }
    if (!mainDisabled && waiting.current !== null) {
      if (active === waiting.current) mainRef.current?.focus();
      waiting.current = null;
    }
  }, [mainDisabled]);

  return createPortal(
    <div
      className="dialog-backdrop"
      onPointerDown={(event) => (pressedOutside.current = event.target === event.currentTarget)}
      onClick={(event) => {
        if (pressedOutside.current && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={`dialog ${width}${className === undefined ? '' : ` ${className}`}`}
        role={alert ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={message ? bodyId : undefined}
        data-testid={testId}
        onKeyDown={(event) => {
          event.stopPropagation();
          onKeyDown?.(event);
          if (event.key === 'Escape' && !event.defaultPrevented) onClose();
        }}
      >
        <div className="dialog-head">
          <h2 id={titleId}>{title}</h2>
          {reports && (
            <Tooltip text={t('report.title')}>
              <button
                type="button"
                className="tool quiet icon-only"
                aria-label={t('report.title')}
                data-testid={`${testId}-report`}
                data-aside
                onClick={openReport}
              >
                <Icon of="report" />
              </button>
            </Tooltip>
          )}
          <button
            ref={closeRef}
            type="button"
            className="tool quiet icon-only"
            aria-label={t('actions.close')}
            data-testid={`${testId}-x`}
            onClick={onClose}
          >
            <Icon of="close" />
          </button>
        </div>
        <div ref={bodyRef} id={bodyId} className="dialog-body">
          {children}
        </div>
        {(main !== undefined || cancel !== false || secondary !== undefined) && (
          <div className="dialog-actions">
            {secondary !== undefined && <div className="dialog-secondary">{secondary}</div>}
            {cancel !== false && (
              <button
                ref={cancelRef}
                type="button"
                className="tool"
                data-testid={cancel?.testId}
                onClick={cancel?.onClick ?? onClose}
              >
                {cancel?.label ?? t('actions.cancel')}
              </button>
            )}
            {main !== undefined && (
              <button
                ref={mainRef}
                type={main.form === undefined ? 'button' : 'submit'}
                form={main.form}
                className={main.danger === true ? 'tool primary danger' : 'tool primary'}
                data-testid={main.testId}
                aria-describedby={main.describedBy}
                disabled={main.disabled}
                onClick={main.onClick}
              >
                {main.label}
              </button>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
