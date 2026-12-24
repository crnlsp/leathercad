import { expect, test } from '@playwright/test';

import { withApp } from './launchApp.js';

/**
 * What a screen reader is told, where Orca's log showed the app saying a thing
 * twice or not at all (1.8's *Orca by ear*). Orca itself cannot run on CI: these
 * hold what it reads — names, descriptions, states and live regions.
 */

test('a control’s tooltip describes it before it has the focus, so it is said once', async () => {
  // The words used to arrive with the tooltip, as the focus did: Orca read the
  // description, then read it again as a description that had changed.
  await withApp(async (window) => {
    const polyline = window.getByTestId('tool-polyline');
    const words = /Enter finishes/;
    await expect(polyline).toHaveAccessibleDescription(words);
    const before = await polyline.getAttribute('aria-description');
    await polyline.focus();
    await expect(window.getByRole('tooltip', { name: words })).toBeVisible();
    expect(await polyline.getAttribute('aria-description')).toBe(before);
    await expect(polyline).not.toHaveAttribute('aria-describedby');

    // A tooltip that only repeats an icon's name describes nothing more.
    const report = window.getByTestId('report-open');
    await expect(report).toHaveAccessibleName('Report a problem');
    await report.focus();
    await expect(window.getByRole('tooltip', { name: 'Report a problem' })).toBeVisible();
    await expect(report).toHaveAccessibleDescription('');
  });
});
