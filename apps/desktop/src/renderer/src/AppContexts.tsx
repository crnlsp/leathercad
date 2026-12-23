import type { ReactNode } from 'react';

import type { I18n } from '../../shared/i18n.js';
import { I18nProvider } from './i18n.js';
import { ReportContext } from './reportContext.js';

/** What every part of the window may ask for: its words, and *Report a problem*. */
export function AppContexts({
  i18n,
  report,
  children,
}: {
  i18n: I18n;
  report: () => void;
  children: ReactNode;
}) {
  return (
    <I18nProvider value={i18n}>
      <ReportContext value={report}>{children}</ReportContext>
    </I18nProvider>
  );
}
