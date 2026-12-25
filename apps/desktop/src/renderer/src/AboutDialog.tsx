import type { UpdateStatus } from '@leathercad/platform';
import { useRef, useState } from 'react';

import iconUrl from '../../../build/icon.svg';
import { Dialog } from './Dialog.js';
import { useI18n } from './i18n.js';
import { MessageDialog } from './MessageDialog.js';
import { getPlatformHost } from './platformBridge.js';
import { UpdateLine } from './UpdateLine.js';

/**
 * About LeatherCAD (8.7), from Help and from macOS's app menu: the one place
 * the application says what it is. The full-colour icon is the product's
 * picture, not chrome, so this is the one place in the window it appears.
 * Under the version, whether a newer one exists (8.9).
 */
export function AboutDialog({
  version,
  updates,
  onClose,
}: {
  version: string | null;
  updates: UpdateStatus;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const noticesRef = useRef<HTMLButtonElement>(null);
  // The third-party notices, once read: their text, or null where a
  // development build wrote none (U.20).
  const [notices, setNotices] = useState<{ readonly text: string | null } | null>(null);

  const host = getPlatformHost();
  return (
    <>
      <Dialog
        title="LeatherCAD"
        kind="tells"
        testId="about-dialog"
        className="about-dialog"
        onClose={onClose}
        cancel={{ label: t('actions.close'), testId: 'about-close' }}
        secondary={
          <>
            <button
              type="button"
              className="tool"
              data-testid="about-log-folder"
              onClick={() => void host.showLogFolder().catch(() => undefined)}
            >
              {t('about.logFolder')}
            </button>
            <button
              type="button"
              className="tool"
              ref={noticesRef}
              data-testid="about-notices"
              onClick={() =>
                void host
                  .readNotices()
                  .then((text) => setNotices({ text }))
                  .catch(() => undefined)
              }
            >
              {t('about.notices')}
            </button>
          </>
        }
      >
        <div className="about-identity">
          <img src={iconUrl} width={64} height={64} alt="" />
          <p className="selectable" data-testid="about-version">
            {t('about.version', { version: version ?? '…' })}
          </p>
        </div>
        <UpdateLine status={updates} />
        <p>{t('about.blurb')}</p>
        {/* An https link: the window-open handler sends it to the browser. */}
        <p>
          <a href="https://github.com/crnlsp/leathercad" target="_blank" rel="noreferrer">
            {t('about.source')}
          </a>
        </p>
        <p className="dialog-note">{t('about.reporting')}</p>
      </Dialog>
      {notices !== null && (
        <MessageDialog
          title={t('about.notices')}
          testId="notices"
          width="wide"
          page
          onClose={() => {
            setNotices(null);
            noticesRef.current?.focus();
          }}
        >
          {/* In the interface's face: no monospace is vendored, and the
            notices' rules of = and - read well enough without one. */}
          <pre
            className="notices-text"
            data-testid="notices-text"
            role="region"
            aria-label={t('about.notices')}
            tabIndex={0}
          >
            {notices.text ?? t('about.noticesInDevelopment')}
          </pre>
        </MessageDialog>
      )}
    </>
  );
}
