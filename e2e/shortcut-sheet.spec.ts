import { expect, test, type Page } from '@playwright/test';

import { closeApp } from './closeApp.js';
import { caption } from './keyCaption.js';
import { openApp, openSample } from './launchApp.js';

async function withSample(run: (window: Page) => Promise<void>): Promise<void> {
  const { app, window } = await openApp();
  try {
    await openSample(window);
    await run(window);
  } finally {
    await closeApp(app);
  }
}

test('Ctrl+/ opens a sheet to read, which narrows by name or key as you type (U.32)', async () => {
  await withSample(async (window) => {
    await window.keyboard.press('ControlOrMeta+/');
    const sheet = window.getByTestId('shortcut-sheet');
    const filter = window.getByTestId('shortcut-filter');
    await expect(filter).toBeFocused();
    // In the accessibility tree before it has anything to say, so it is read.
    await expect(sheet.getByRole('status')).toHaveText('');
    await expect(sheet.getByRole('heading', { level: 3 })).toHaveText([
      'Design',
      'Sheets',
      'Editing',
      'Project and window',
    ]);

    await filter.fill('paste');
    await expect(window.getByTestId('sheet-shortcut-pastePieces')).toBeVisible();
    await expect(window.getByTestId('sheet-shortcut-undo')).toHaveCount(0);
    await expect(sheet.getByRole('heading', { level: 3 })).toHaveText(['Editing']);

    await filter.fill(caption('Ctrl+Shift+S'));
    await expect(sheet.locator('.shortcut-does')).toHaveText(['Save as']);

    // By the names on the keycaps, in any order; not every Ctrl row with a z.
    await filter.fill(process.platform === 'darwin' ? 'command z' : 'control z');
    await expect(sheet.locator('.shortcut-does')).toHaveText(['Undo', 'Redo']);
    await filter.fill('arrow');
    await expect(window.getByTestId('sheet-shortcut-nudgeLeft')).toBeVisible();
    await filter.fill('fixed');
    await expect(window.getByTestId('sheet-shortcut-cancel')).toBeVisible();
    await expect(window.getByTestId('sheet-shortcut-undo')).toHaveCount(0);

    await filter.fill('zoom +');
    await expect(window.getByTestId('sheet-shortcut-zoomIn')).toBeVisible();

    await filter.fill('nothing of the kind');
    await expect(window.getByTestId('shortcut-none')).toHaveText(
      'No shortcut matches “nothing of the kind”.',
    );
    await expect(sheet.locator('.shortcut-row')).toHaveCount(0);
  });
});

test('Change… opens Settings at that shortcut; a fixed one only says so (U.32)', async () => {
  await withSample(async (window) => {
    await window.keyboard.press('?');
    await expect(window.getByTestId('sheet-shortcut-cancel')).toContainText('Fixed');
    await expect(window.getByTestId('sheet-change-cancel')).toHaveCount(0);
    const height = async (id: string): Promise<number> =>
      (await window.getByTestId(`sheet-shortcut-${id}`).locator('.shortcut-actions').boundingBox())!
        .height;
    expect(await height('cancel')).toBe(await height('undo'));

    // Far down Settings' list, so it is in view only if it was scrolled to.
    await window.getByTestId('sheet-change-rename').click();
    await expect(window.getByTestId('shortcut-sheet')).toHaveCount(0);
    const change = window.getByTestId('change-rename');
    await expect(change).toBeFocused();
    await expect(change).toBeInViewport();

    // Once: coming back to the section does not take the focus again.
    await window.getByTestId('settings-tab-general').click();
    await window.getByTestId('settings-tab-shortcuts').click();
    await expect(window.getByTestId('settings-tab-shortcuts')).toBeFocused();
    await expect(change).not.toBeInViewport();
  });
});

test('the sheet shows the maker’s own keys, and finds a shortcut by them (U.32, U.12)', async () => {
  await withSample(async (window) => {
    await window.keyboard.press('?');
    await window.getByTestId('sheet-change-save').click();
    await expect(window.getByTestId('change-save')).toBeFocused();
    await window.keyboard.press('Enter');
    await window.keyboard.press('F9');
    await expect(window.getByTestId('shortcut-keys-save').locator('kbd')).toHaveText('F9');
    await window.getByTestId('settings-dialog-x').click();

    await window.keyboard.press('?');
    await window.getByTestId('shortcut-filter').fill('F9');
    await expect(window.getByTestId('sheet-shortcut-save').locator('kbd')).toHaveText('F9');
  });
});
