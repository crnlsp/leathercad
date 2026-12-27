import { expect, test } from '@playwright/test';

import { expectFeatures } from './counts.js';
import { drawAPanel, expectNoViolations, withApp } from './launchApp.js';
import { shownIn } from './select.js';

/**
 * 9.21: an outline offers *Add › Skive band*. The band follows the edge, reads
 * its width and the thickness left in Properties, and every change is one
 * step of undo — the band itself included.
 */
test('an outline takes a skive band, edited in Properties and undone a step at a time (9.21)', async () => {
  await withApp(async (window) => {
    await drawAPanel(window, { parts: '1' });
    const panel = window.getByTestId('property-panel');
    const field = (label: string) =>
      panel.locator('label', { hasText: new RegExp(`^${label}`) }).locator('input');
    const set = async (label: string, value: string): Promise<void> => {
      await field(label).fill(value);
      await field(label).press('Enter');
    };

    await panel.getByTestId('add-skive-band').click();
    await expectFeatures(window, '2');
    await expect(panel.getByRole('heading', { name: 'Skive' })).toBeVisible();
    await expect(shownIn(panel.getByTestId('follows'))).toHaveText(/› Outline$/);
    await expect(field('Width')).toHaveValue('10');
    await expect(field('Thickness left')).toHaveValue('0.6');
    // Its line is the band's inner edge: it reads a length, and no area.
    await expect(panel.getByTestId('measured-length')).toBeVisible();
    await expect(panel).not.toContainText('Area');
    // A band's line is where the thinning stops, not a line to punch along.
    await expect(panel.getByTestId('add-hole-row')).toHaveCount(0);

    await set('Width', '6');
    await expect(field('Width')).toHaveValue('6');
    await set('Thickness left', '0.4');
    await expect(field('Thickness left')).toHaveValue('0.4');
    await expectNoViolations(window, 'a skive band in Properties');

    // Each edit is a step: the thickness, the width, then the band itself.
    await window.getByTestId('undo').click();
    await expect(field('Thickness left')).toHaveValue('0.6');
    await window.getByTestId('undo').click();
    await expect(field('Width')).toHaveValue('10');
    await window.getByTestId('undo').click();
    await expectFeatures(window, '1');
    await window.getByTestId('redo').click();
    await expectFeatures(window, '2');
  });
});
