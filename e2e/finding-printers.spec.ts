import { expect, test } from '@playwright/test';

import { closeApp } from './closeApp.js';
import { ONE_PRINTER, fakeCups } from './fakeCups.js';
import { launchApp, openSample } from './launchApp.js';
import { expectPieces } from './counts.js';
import { expectChosen } from './select.js';

test.skip(process.platform === 'win32', 'no CUPS on Windows: the preview saves a PDF instead');

/**
 * Asking CUPS for its printers takes a second or two. Until it answers, the
 * Print dialog says it is looking, rather than showing an empty Printer and a
 * Print button that is disabled for no stated reason.
 */
test('the Print dialog says it is looking for printers until they are found', async () => {
  const cups = fakeCups(`sleep 2\n${ONE_PRINTER}`);
  const app = await launchApp({ env: { PATH: `${cups.bin}:${process.env['PATH'] ?? ''}` } });
  try {
    const window = await app.firstWindow();
    await window.waitForLoadState('domcontentloaded');
    await openSample(window);
    await expectPieces(window, '3');

    await window.getByTestId('print').click();
    const dialog = window.getByTestId('print-preview');
    await expect(dialog.getByTestId('print-finding-printers')).toHaveText('Looking for printers…');
    // That it is looking, and no more: CUPS does not say how far it is.
    await expect(dialog.getByTestId('print-finding-printers').getByTestId('spinner')).toBeVisible();
    await expect(dialog.getByRole('progressbar')).toHaveCount(0);
    await expectChosen(dialog.getByTestId('print-printer'), 'LeatherCAD_Test');
    await expect(dialog.getByTestId('print-finding-printers')).toHaveCount(0);
  } finally {
    await closeApp(app);
  }
});
