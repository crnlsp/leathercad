import { useCallback, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';

import { AreaBoundary } from './Failure.js';
import type { LcpJob } from './lcpJob.js';
import { getPlatformHost } from './platformBridge.js';
import { ReportContext } from './reportContext.js';
import { NO_DRAFT, ReportDialog, type ReportDraft, type WindowPicture } from './ReportDialog.js';

/** After two frames what was just closed is gone from the screen too. */
const painted = (): Promise<void> =>
  new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

const asUrl = (bytes: Uint8Array): Promise<string> =>
  new Promise((done, failed) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.onerror = () => failed(reader.error);
    reader.readAsDataURL(new Blob([Uint8Array.from(bytes)], { type: 'image/png' }));
  });

async function takePicture(): Promise<WindowPicture | null> {
  try {
    const bytes = await getPlatformHost().captureWindow();
    return bytes === null ? null : { bytes, url: await asUrl(bytes) };
  } catch {
    return null;
  }
}

/**
 * *Report a problem* (U.36), from the corner's button, Help, and a dialog's
 * head, over which it opens. Its caller draws `dialog` after the window, and
 * makes the window inert meanwhile, any dialog in it left as it is. The
 * window's picture is taken first, so neither the menu, a tooltip nor the
 * dialog is in it, and dropped as the dialog closes. Focus goes back where it
 * was. The words are kept in memory, never on disk, until the issue page has
 * opened: a press beside the dialog must not lose them.
 */
export function useProblemReport(
  /** The project on the board as it is now; null on the start screen. */
  project: (() => LcpJob) | null,
): { readonly open: () => void; readonly dialog: ReactNode } {
  const [shown, setShown] = useState<{
    readonly picture: WindowPicture | null;
    readonly opener: Element | null;
    readonly draft: ReportDraft;
  } | null>(null);
  const opening = useRef(false);
  const draft = useRef<ReportDraft>(NO_DRAFT);
  const keep = useCallback((next: ReportDraft) => {
    draft.current = next;
  }, []);

  const open = useCallback(() => {
    if (opening.current) return;
    opening.current = true;
    void (async () => {
      try {
        // The Help menu closes, and gives its button the focus.
        await painted();
        const opener = document.activeElement;
        // Its tooltip goes with the focus.
        if (opener instanceof HTMLElement) opener.blur();
        await painted();
        setShown({ picture: await takePicture(), opener, draft: draft.current });
      } finally {
        opening.current = false;
      }
    })();
  }, []);

  if (shown === null) return { open, dialog: null };
  const close = (): void => {
    // Drawn first: the window takes no focus while the report is over it.
    flushSync(() => setShown(null));
    if (shown.opener instanceof HTMLElement) shown.opener.focus();
  };
  return {
    open,
    dialog: (
      <ReportContext value={null}>
        <AreaBoundary area="dialog" testArea="report" retryOn={[]} onClose={close}>
          <ReportDialog
            picture={shown.picture}
            project={project}
            draft={shown.draft}
            onDraft={keep}
            onClose={close}
          />
        </AreaBoundary>
      </ReportContext>
    ),
  };
}
