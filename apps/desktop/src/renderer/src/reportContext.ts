import { createContext } from 'react';

/**
 * Opens *Report a problem* (U.36), for a part of the window that failed to
 * draw; null where it cannot be offered, as in the report's own dialog.
 */
export const ReportContext = createContext<(() => void) | null>(null);
