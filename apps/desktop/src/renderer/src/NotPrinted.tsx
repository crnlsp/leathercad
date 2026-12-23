import type { Project } from '@leathercad/domain';

import { useI18n } from './i18n.js';
import { SeverityGlyph } from './SeverityGlyph.js';
import { describeNotPrinted } from './sheetWords.js';
import { printStatusFor } from './sheets.js';

/**
 * The pieces that will not be on the paper — a hidden one, usually — said where
 * paper is about to be made, or in the file for a cutter: Print and the export
 * dialog. A maker who hid a piece to see past it would otherwise find out at
 * the bench. Nothing when every piece is there; the Sheets view says why one is not.
 */
export function NotPrinted({ project, on }: { project: Project; on: 'paper' | 'file' }) {
  const i18n = useI18n();
  const words = describeNotPrinted(project.parts, printStatusFor(project), i18n, on);
  if (words === null) return null;
  return (
    <p className="print-status warning" data-testid="not-printed">
      <SeverityGlyph severity="warning" />
      <span>{words}</span>
    </p>
  );
}
