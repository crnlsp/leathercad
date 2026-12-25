import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { closeApp } from './closeApp.js';
import { drawAPanel, openApp, readPosition } from './launchApp.js';
import { expectPieces, expectSelected } from './counts.js';

/** Slice 8.8: the right-click menu, on the board and in Parts. */

/** Right-clicks the canvas at a point on it. */
async function rightClick(window: Page, x: number, y: number): Promise<void> {
  const box = (await window.getByTestId('editor-canvas').boundingBox())!;
  await window.mouse.click(box.x + x, box.y + y, { button: 'right' });
}

const menu = (window: Page) => window.getByTestId('context-menu');

test('a right-click selects what is under it and offers what it can take (8.8)', async () => {
  const { app, window } = await openApp();
  try {
    await drawAPanel(window, { left: 150 });
    await window.getByTestId('tool-select').click();

    await rightClick(window, 150, 200);
    await expect(menu(window)).toBeVisible();
    await expectSelected(window, '1', 'pieces');
    await expect(window.getByTestId('context-duplicate-part')).toBeFocused();

    await window.getByTestId('context-duplicate-part').click();
    await expect(menu(window)).toBeHidden();
    await expectPieces(window, '2');
  } finally {
    await closeApp(app);
  }
});

test('a right-click inside a selection keeps all of it, and one undo takes the action back (8.8)', async () => {
  const { app, window } = await openApp();
  try {
    await drawAPanel(window, { left: 100 });
    await drawAPanel(window, { left: 350 });
    await window.getByTestId('tool-select').click();
    const box = (await window.getByTestId('editor-canvas').boundingBox())!;
    await window.mouse.click(box.x + 100, box.y + 200);
    await window.keyboard.down('Shift');
    await window.mouse.click(box.x + 350, box.y + 200);
    await window.keyboard.up('Shift');
    await expectSelected(window, '2', 'pieces');

    await rightClick(window, 350, 200);
    await expectSelected(window, '2', 'pieces');
    await window.getByTestId('context-lock').click();

    const locks = window.locator('[data-testid^="feature-locked-"]');
    await expect(locks.nth(0)).toHaveAccessibleName('Unlock');
    await expect(locks.nth(1)).toHaveAccessibleName('Unlock');

    await window.getByTestId('undo').click();
    await expect(locks.nth(0)).toHaveAccessibleName('Lock');
    await expect(locks.nth(1)).toHaveAccessibleName('Lock');
  } finally {
    await closeApp(app);
  }
});

test('a locked piece is still reached by a right-click on the board, to unlock it (8.8)', async () => {
  const { app, window } = await openApp();
  try {
    await drawAPanel(window, { left: 150 });
    await rightClick(window, 150, 200);
    await window.getByTestId('context-lock').click();
    await window.getByTestId('tool-select').click();

    await rightClick(window, 150, 200);
    await expect(window.getByTestId('context-lock')).toHaveText(/Unlock/);
    // Locked, so it cannot be flipped or deleted; the menu says so.
    await expect(window.getByTestId('context-delete')).toHaveAttribute('aria-disabled', 'true');
    await window.getByTestId('context-lock').click();

    await expect(window.locator('[data-testid^="feature-locked-"]').first()).toHaveAccessibleName(
      'Lock',
    );
  } finally {
    await closeApp(app);
  }
});

test('the menu shortcut opens without Chromium generating a contextmenu event (#194)', async () => {
  const { app, window } = await openApp();
  try {
    await drawAPanel(window, { parts: '1' });
    const tool = window.getByTestId('tool-select');
    await tool.focus();
    // Untrusted key events have no browser default action: this reproduces
    // the missing native contextmenu event on macOS on every test platform.
    await tool.evaluate((element) =>
      element.dispatchEvent(
        new KeyboardEvent('keydown', {
          code: 'F10',
          key: 'F10',
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
    await expect(menu(window)).toBeVisible();
    await expect(window.getByTestId('context-duplicate-part')).toBeFocused();
  } finally {
    await closeApp(app);
  }
});

test('each menu shortcut opens one menu, without a second browser default (#194)', async () => {
  const { app, window } = await openApp();
  try {
    await drawAPanel(window, { parts: '1' });
    const count = await window.evaluateHandle(() => {
      const count = { events: 0 };
      window.addEventListener(
        'contextmenu',
        () => {
          count.events += 1;
        },
        true,
      );
      return count;
    });
    for (const shortcut of ['Shift+F10', 'ContextMenu']) {
      await window.getByTestId('tool-select').focus();
      await count.evaluate((c) => {
        c.events = 0;
      });
      await window.keyboard.press(shortcut);
      await expect(menu(window)).toBeVisible();
      expect(await count.evaluate((c) => c.events)).toBe(1);
      await window.keyboard.press('Escape');
      await expect(menu(window)).toBeHidden();
    }
  } finally {
    await closeApp(app);
  }
});

test('a tab opens its own keyboard menu instead of the board menu (#194)', async () => {
  const { app, window } = await openApp();
  try {
    await drawAPanel(window, { parts: '1' });
    const tab = window.locator('.tab-name[aria-selected="true"]');
    await tab.focus();
    await window.keyboard.press('Shift+F10');
    await expect(window.getByTestId('tab-menu')).toBeVisible();
    await expect(menu(window)).toHaveCount(0);
    await window.keyboard.press('Escape');
    await expect(tab).toBeFocused();
  } finally {
    await closeApp(app);
  }
});

test('Shift+F10 opens the menu about what is selected on the board, wherever focus is (8.8)', async () => {
  const { app, window } = await openApp();
  try {
    await drawAPanel(window, { left: 150 });
    const box = (await window.getByTestId('editor-canvas').boundingBox())!;
    await window.getByTestId('tool-select').click();
    await window.mouse.click(box.x + 150, box.y + 200);
    await expectSelected(window, '1', 'pieces');

    // On the tool just chosen, and on the board itself, whose own right-click
    // asks what is under a pointer the keys do not have.
    for (const from of ['tool-select', 'editor-canvas']) {
      await window.getByTestId(from).focus();
      await window.keyboard.press('Shift+F10');
      await expect(menu(window), from).toBeVisible();
      await expect(window.getByTestId('context-duplicate-part')).toBeFocused();
      await window.keyboard.press('Escape');
      await expect(window.getByTestId(from)).toBeFocused();
    }

    // With nothing selected there is nothing to offer.
    await window.mouse.click(box.x + 20, box.y + 20);
    await window.keyboard.press('Shift+F10');
    await expect(menu(window)).toBeHidden();
  } finally {
    await closeApp(app);
  }
});

test('flipping a piece from its outline takes its rivet to the mirrored place, as one undo (Q28)', async () => {
  const { app, window } = await openApp();
  try {
    await drawAPanel(window, { left: 150 });
    const box = (await window.getByTestId('editor-canvas').boundingBox())!;
    await window.getByTestId('tool-hardware').click();
    await window.mouse.click(box.x + 170, box.y + 205);
    const read = async (label: string) =>
      Number(await window.getByTestId('property-panel').getByLabel(label).inputValue());
    const rows = window.locator('[data-testid^="feature-row-"]');
    await expect(rows).toHaveCount(2);

    await rows.nth(0).click();
    const left = await readPosition(window, 'Left');
    const width = await read('Width');
    await rows.nth(1).click();
    const rivet = await readPosition(window, 'Left');
    const diameter = await read('Diameter');

    await window.getByTestId('tool-select').click();
    await rightClick(window, 150, 200);
    await window.getByTestId('context-flip-horizontal').click();

    await rows.nth(1).click();
    // Three readings each shown to 0.01 mm; the unit tests hold the exact place.
    // Its box's left edge, where its right edge was mirrored to.
    expect(await readPosition(window, 'Left')).toBeCloseTo(
      2 * (left + width / 2) - rivet - diameter,
      1,
    );
    await rows.nth(0).click();
    expect(await readPosition(window, 'Left')).toBeCloseTo(left, 2);

    await window.getByTestId('undo').click();
    await rows.nth(1).click();
    expect(await readPosition(window, 'Left')).toBeCloseTo(rivet, 2);
  } finally {
    await closeApp(app);
  }
});

test('the menu opens from the keyboard on a Parts row, and Escape gives focus back (8.8)', async () => {
  const { app, window } = await openApp();
  try {
    await drawAPanel(window, { left: 150 });
    const row = window.locator('[data-testid^="feature-row-"]').first();
    await row.focus();

    await window.keyboard.press('Shift+F10');
    await expect(menu(window)).toBeVisible();
    await expect(window.getByTestId('context-duplicate-part')).toBeFocused();

    await window.keyboard.press('Escape');
    await expect(menu(window)).toBeHidden();
    await expect(row).toBeFocused();
    // Escape closed the menu; it did not also clear the selection.
    await expectSelected(window, '1', 'pieces');
  } finally {
    await closeApp(app);
  }
});

test('an item chosen by the keys gives the focus back to what the menu was about', async () => {
  // As Escape does. It was left on nothing, so the next Tab started from the
  // top of the window, and a screen reader said the window's name.
  const { app, window } = await openApp();
  const file = join(test.info().outputDir, 'Belt.lcp');
  try {
    await drawAPanel(window, { left: 150 });
    const row = window.locator('[data-testid^="feature-row-"]').first();
    await row.focus();
    await window.keyboard.press('Shift+F10');
    await window.getByTestId('context-lock').focus();
    await window.keyboard.press('Enter');
    await expect(menu(window)).toBeHidden();
    await expect(row).toBeFocused();

    // The same out of a dialog the item opened: *Move to Trash…*, not done.
    await app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
    }, file);
    await window.keyboard.press('ControlOrMeta+s');
    await expect.poll(() => existsSync(file)).toBe(true);
    const tab = window.locator('.tab-name[aria-selected="true"]');
    await tab.focus();
    await window.keyboard.press('Shift+F10');
    await window.getByTestId('tab-trash').focus();
    await window.keyboard.press('Enter');
    await expect(window.getByTestId('trash-dialog-close')).toBeFocused();
    await window.keyboard.press('Escape');
    await expect(tab).toBeFocused();
  } finally {
    await closeApp(app);
  }
});
