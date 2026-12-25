import type { ReactNode } from 'react';

import { Dialog, type DialogWidth } from './Dialog.js';
import { useI18n } from './i18n.js';

/**
 * Something to read, and Close (U.20): the app's own dialog where the main
 * process used to open a native message box — *a recent project is gone* —
 * or a bare window, for the third-party notices.
 *
 * With `confirm`, a question: its action beside *Cancel*, as a tab's *Move
 * file to Trash…* asks (8.12). A dangerous one starts on *Cancel* (U.27).
 */
export function MessageDialog({
  title,
  testId,
  width,
  page = false,
  onClose,
  confirm,
  children,
}: {
  title: string;
  testId: string;
  width?: DialogWidth;
  /** Its text is a page to read through, too long to be said as it opens. */
  page?: boolean;
  onClose: () => void;
  /** An action to confirm: its words, and what it does once chosen. */
  confirm?: { readonly label: string; readonly danger?: boolean; readonly onConfirm: () => void };
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <Dialog
      title={title}
      kind={confirm === undefined ? 'tells' : confirm.danger === true ? 'destroys' : 'acts'}
      testId={testId}
      width={width}
      message={!page}
      onClose={onClose}
      cancel={{
        label: confirm === undefined ? t('actions.close') : t('actions.cancel'),
        testId: `${testId}-close`,
      }}
      main={
        confirm === undefined
          ? undefined
          : {
              label: confirm.label,
              danger: confirm.danger,
              testId: `${testId}-confirm`,
              onClick: confirm.onConfirm,
            }
      }
    >
      {children}
    </Dialog>
  );
}
