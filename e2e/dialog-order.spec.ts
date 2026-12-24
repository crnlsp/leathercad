import { resolve } from 'node:path';

import { expect, test, type ElectronApplication, type Page } from '@playwright/test';

import { drawAPanel, openSample, withApp } from './launchApp.js';

/**
 * A dialog that comes while another is open, by itself (1.8's QA-2): it is on
 * top, has the keys, and what was open is still there under it — or gone,
 * where it was about a project no longer in front.
 */

/** A project double-clicked in the file manager while the app runs (8.11). */
async function openedFromOutside(app: ElectronApplication, path: string): Promise<void> {
  await app.evaluate(({ app: running }, file) => {
    running.emit('second-instance', {}, ['leathercad', file], '/');
  }, path);
}

/** What a click in the middle of the window would press: a dialog's test id. */
const onTop = (window: Page): Promise<string | null> =>
  window.evaluate(() => {
    const at = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    return at?.closest<HTMLElement>('[aria-modal="true"]')?.dataset['testid'] ?? null;
  });

const older = resolve(import.meta.dirname, '../fixtures/format/v17-fold-thickness.lcp');

test('quitting with the report open asks about unsaved work over it', async () => {
  await withApp(async (window, app) => {
    await drawAPanel(window, { parts: '1' });
    await window.getByTestId('help-menu').click();
    await window.getByTestId('help-report').click();
    await expect(window.getByTestId('report-dialog')).toBeVisible();
    const before = window.getByTestId('report-dialog').getByRole('textbox').first();
    await before.focus();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
    await expect(window.getByTestId('unsaved-cancel')).toBeFocused();
    expect(await onTop(window)).toBe('unsaved-dialog');
    await expect(window.locator('[aria-modal="true"]:not([inert] *)')).toHaveCount(1);
    await window.keyboard.press('Escape');
    await expect(window.getByTestId('unsaved-dialog')).toHaveCount(0);
    await expect(window.getByTestId('report-dialog')).toBeVisible();
    // The keys are back where they were in it (QA2-7).
    await expect(before).toBeFocused();
  });
});

test('a project opened from outside never takes another’s place in Print or Export', async () => {
  await withApp(async (window, app) => {
    await openSample(window);
    for (const [open, dialog] of [
      ['ControlOrMeta+p', 'print-preview'],
      ['ControlOrMeta+e', 'export-dialog'],
    ] as const) {
      await window.keyboard.press(open);
      await expect(window.getByTestId(dialog)).toBeVisible();
      await openedFromOutside(app, older);
      const notice = window.getByTestId('opened-notice');
      await expect(notice).toBeVisible();
      await expect(window.getByTestId(dialog)).toHaveCount(0);
      expect(await onTop(window)).toBe('opened-notice');
      // Read, and the keys are on the board of the project it is about (QA2-6).
      await window.keyboard.press('Escape');
      await expect(notice).toHaveCount(0);
      await expect(window.getByTestId('editor-canvas')).toBeFocused();
      await window.keyboard.press('ControlOrMeta+w');
      await expect(window.getByTestId(dialog)).toHaveCount(0);
    }
  });
});

test('an iron’s menu low in Settings is seen whole (QA2-5)', async () => {
  await withApp(async (window) => {
    await window.keyboard.press('ControlOrMeta+Comma');
    await window.getByTestId('settings-tab-tools').click();
    const pane = window.getByTestId('settings-pane-tools');
    const more = pane.locator('[data-testid^="iron-menu-"][aria-haspopup="menu"]').last();
    // Its row the last one seen in the pane.
    await more.evaluate((button) => button.scrollIntoView({ block: 'end' }));
    await more.click();
    const items = window.getByRole('menu').getByRole('menuitem');
    await expect(items.first()).toBeVisible();
    for (const item of await items.all()) {
      const pressed = await item.evaluate((each) => {
        const box = each.getBoundingClientRect();
        const at = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return at !== null && each.contains(at);
      });
      expect(pressed, `${String(await item.textContent())} can be pressed`).toBe(true);
    }
  });
});

test('Enter twice in a field of Settings keeps the value and the dialog (QA2-1)', async () => {
  await withApp(async (window) => {
    await window.keyboard.press('ControlOrMeta+Comma');
    await window.getByTestId('settings-tab-tools').click();
    const margin = window.getByTestId('setting-margin').getByRole('textbox');
    await margin.fill('4.5');
    await margin.press('Enter');
    await window.keyboard.press('Enter');
    await window.keyboard.press('Enter');
    await expect(window.getByTestId('settings-dialog')).toBeVisible();
    await expect(margin).toHaveValue('4.5');
    await expect(margin).toBeFocused();
    // Escape still closes it, from wherever the focus was.
    await window.keyboard.press('Enter');
    await window.keyboard.press('Escape');
    await expect(window.getByTestId('settings-dialog')).toHaveCount(0);
  });
});
