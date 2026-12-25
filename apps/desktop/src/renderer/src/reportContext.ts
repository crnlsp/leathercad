import { createContext } from 'react';

/**
 * Opens *Report a problem* (U.36), for a dialog, which covers the corner's
 * button, and a part of the window that failed to draw; null where it is not
 * offered, as in the report's own dialog.
 */
export const ReportContext = createContext<(() => void) | null>(null);
