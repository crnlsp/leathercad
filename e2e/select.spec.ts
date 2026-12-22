import { expect, test } from '@playwright/test';

import { closeApp } from './closeApp.js';
import { launchApp } from './launchApp.js';
import { openSettings } from './openSettings.js';
import { choose, expectChosen, openSelect, shownIn } from './select.js';

/**
 * The one select (U.28): every choice works by the keys alone, keeps its keys
 * to itself, and reads to a screen reader as a named combobox with a value.
 */
test('a select is worked by the keys alone, and its keys go no further', async () => {
  const app = await launchApp();
  try {
    const window = await app.firstWindow();
    await window.getByTestId('tool-hardware').click();
    const punch = window.getByTestId('hardware-type');
    await expect(shownIn(punch)).toHaveText('Rivet');

    await punch.focus();
    await window.keyboard.press('Enter');
    await expect(punch).toHaveAttribute('aria-expanded', 'true');
    await window.keyboard.press('ArrowDown');
    await window.keyboard.press('Enter');
    await expectChosen(punch, 'snap');
    await expect(punch).toBeFocused();

    // A letter opens it on what it begins, rather than choosing a tool, and
    // Escape leaves the choice as it was.
    await window.keyboard.press('e');
    await expect(window.locator('[role="option"][data-value="eyelet"]')).toBeFocused();
    await window.keyboard.press('Escape');
    await expectChosen(punch, 'snap');
    await expect(punch).toBeFocused();
    await expect(window.getByTestId('tool-hardware')).toHaveClass(/active/);

    // Tab leaves the list as Escape does; a press elsewhere closes it too.
    await window.keyboard.press('ArrowDown');
    await window.keyboard.press('End');
    await window.keyboard.press('Tab');
    await expect(window.getByRole('listbox')).toHaveCount(0);
    await expect(punch).toBeFocused();
    await openSelect(punch);
    await window.getByTestId('editor-canvas').click();
    await expect(window.getByRole('listbox')).toHaveCount(0);
    await expectChosen(punch, 'snap');
  } finally {
    await closeApp(app);
  }
});

test('a select in a popover and in a dialog leaves both open', async () => {
  const app = await launchApp();
  try {
    const window = await app.firstWindow();
    await window.getByTestId('paper-button').click();
    const paper = window.getByTestId('paper-popover').getByTestId('paper');
    await expect(paper).toBeFocused();
    await window.keyboard.press('Enter');
    await window.keyboard.press('Escape');
    await expect(window.getByTestId('paper-popover')).toBeVisible();
    await choose(paper, 'A3');
    await expect(window.getByTestId('paper-popover')).toBeVisible();
    await window.keyboard.press('Escape');
    await expect(window.getByTestId('paper-popover')).toHaveCount(0);

    await openSettings(window);
    await window.getByTestId('settings-tab-tools').click();
    const teeth = window.getByTestId('iron-style-ks-3.85');
    await choose(teeth, 'round');
    await expectChosen(teeth, 'round');
    await openSelect(teeth);
    await window.keyboard.press('Escape');
    await expect(window.getByTestId('settings-dialog')).toBeVisible();
  } finally {
    await closeApp(app);
  }
});
