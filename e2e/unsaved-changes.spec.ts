import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test, type ElectronApplication, type Locator } from '@playwright/test';

import { closeApp } from './closeApp.js';
import { drawAPanel, openApp } from './launchApp.js';
import { fromProjectMenu, renameProject } from './projectMenu.js';
import { expectPieces } from './counts.js';

/**
 * Slice 5.3a: never lose work silently.
 *
 * Before it, three ordinary actions destroyed unsaved work without a word:
 * closing the window, opening another project, and — for want of a *New* —
 * restarting the app to begin again. And an untouched project read "unsaved"
 * from the moment it opened, so a guard built on that would have nagged about
 * a blank page. See the pre-1.0 audit §2.2 and §5.
 */

/** Asks the window to close, as the window manager's close button does. */
async function requestClose(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
}

/**
 * Resolves once the close went through: the app has quit, however it went. On
 * macOS an app stays running with no window, as the platform's apps do
 * (`window-all-closed` in the main process), so there the window is gone.
 */
async function closed(app: ElectronApplication): Promise<boolean> {
  if (process.platform === 'darwin') {
    return expect
      .poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length))
      .toBe(0)
      .then(
        () => true,
        () => false,
      );
  }
  const launched = app.process();
  if (launched.exitCode !== null) return true;
  return new Promise((done) => {
    const timer = setTimeout(() => done(false), 10_000);
    launched.once('exit', () => {
      clearTimeout(timer);
      done(true);
    });
  });
}

/**
 * Clicks an answer that lets the window go, and resolves once the close went
 * through. The page closes while the click is still being delivered, so
 * Playwright may reject the click itself with "Target page, context or
 * browser has been closed" — a race the click loses at random, not a fault.
 * The close is the signal; the click's own error counts only when the window
 * stayed. The answer is on screen first, so a window that went without
 * asking still fails.
 */
async function clickToClose(app: ElectronApplication, answer: Locator): Promise<boolean> {
  await expect(answer).toBeVisible();
  const clicked = answer.click().then(
    () => undefined,
    (error: unknown) => error,
  );
  const went = await closed(app);
  const failure = await clicked;
  if (!went && failure !== undefined) throw failure;
  return went;
}

test('an untouched project is not unsaved, and closes without asking', async () => {
  const { app, window } = await openApp();
  try {
    await expect(window.getByTestId('announce-save')).not.toHaveText('Unsaved changes');
    await expect(window.getByTestId('status-bar')).not.toContainText('unsaved');

    await requestClose(app);
    expect(await closed(app)).toBe(true);
  } finally {
    await closeApp(app);
  }
});

test('closing with unsaved work asks, and Cancel keeps the work', async () => {
  const { app, window } = await openApp();
  try {
    await drawAPanel(window, { parts: '1' });
    await expect(window.getByTestId('announce-save')).toHaveText('Unsaved changes');

    await requestClose(app);
    const dialog = window.getByTestId('unsaved-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Save changes to “Untitled”?');
    await expect(dialog).toContainText('close');
    // Don't save destroys, so Cancel has the focus (U.27).
    await expect(dialog.getByTestId('unsaved-cancel')).toBeFocused();

    await dialog.getByTestId('unsaved-cancel').click();
    await expect(dialog).toHaveCount(0);
    await expectPieces(window, '1');

    // Escape is Cancel too — once the dialog has taken focus, which it does
    // just after it appears; a key pressed in between goes to the window.
    await requestClose(app);
    await expect(dialog.getByTestId('unsaved-cancel')).toBeFocused();
    await window.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expectPieces(window, '1');

    // And the maker can still choose to throw it away.
    await requestClose(app);
    expect(await clickToClose(app, dialog.getByTestId('unsaved-discard'))).toBe(true);
  } finally {
    await closeApp(app);
  }
});

test('New and Open start a tab of their own, and ask nothing (8.12)', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-')), 'unsaved.lcp');
  const { app, window } = await openApp();
  try {
    await drawAPanel(window, { parts: '1' });
    const dialog = window.getByTestId('unsaved-dialog');
    const tabs = window.getByTestId('tab-strip').getByRole('tab');

    // Ctrl+N: a clean, empty project beside the work, which stays in its tab.
    await window.keyboard.press('ControlOrMeta+n');
    await expect(dialog).toHaveCount(0);
    await expect(tabs).toHaveCount(2);
    await expectPieces(window, '0');
    await expect(window.getByTestId('announce-save')).not.toHaveText('Unsaved changes');
    await expect(window.getByTestId('undo')).toBeDisabled();

    // Saved, then asked for again from the untouched Untitled.
    await app.evaluate(({ dialog: native }, path) => {
      native.showSaveDialog = async () => ({ canceled: false, filePath: path });
    }, file);
    await tabs.first().click();
    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('announce-save')).not.toHaveText('Unsaved changes');
    await tabs.nth(1).click();
    await app.evaluate(({ dialog: native }, path) => {
      native.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
    }, file);
    await fromProjectMenu(window, 'open');
    // Open already: its tab, never a second copy to save over the first.
    await expect(tabs).toHaveCount(2);
    await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
    await expectPieces(window, '1');
  } finally {
    await closeApp(app);
    rmSync(file, { force: true });
  }
});

test('closing a tab with unsaved work asks, and a cancelled save keeps it (8.12)', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-')), 'unsaved.lcp');
  const { app, window } = await openApp();
  try {
    await drawAPanel(window, { parts: '1' });
    await window.keyboard.press('ControlOrMeta+n');
    const dialog = window.getByTestId('unsaved-dialog');
    const tabs = window.getByTestId('tab-strip').getByRole('tab');
    await expect(tabs).toHaveCount(2);

    // An untouched tab closes without a word.
    await window.keyboard.press('ControlOrMeta+w');
    await expect(dialog).toHaveCount(0);
    await expect(tabs).toHaveCount(1);
    await expectPieces(window, '1');

    // The maker backs out of the save dialog: the tab stays, unsaved.
    await app.evaluate(({ dialog: native }) => {
      native.showSaveDialog = async () => ({ canceled: true, filePath: '' });
    });
    await window.keyboard.press('ControlOrMeta+w');
    await expect(dialog).toContainText('Save changes to “Untitled”?');
    await dialog.getByTestId('unsaved-save').click();
    await expect(dialog).toHaveCount(0);
    await expect(tabs).toHaveCount(1);
    await expect(window.getByTestId('announce-save')).toHaveText('Unsaved changes');

    // Saved where they choose, and only then is the tab closed: the last one
    // leaves the app open, on its start screen.
    await app.evaluate(({ dialog: native }, path) => {
      native.showSaveDialog = async () => ({ canceled: false, filePath: path });
    }, file);
    await window.keyboard.press('ControlOrMeta+w');
    await dialog.getByTestId('unsaved-save').click();
    await expect(window.getByTestId('start-screen')).toBeVisible();
    await expect(tabs).toHaveCount(0);
    expect(existsSync(file)).toBe(true);
  } finally {
    await closeApp(app);
    rmSync(file, { force: true });
  }
});

test('closing the window with several unsaved projects asks once, about them all (8.12)', async () => {
  const { app, window } = await openApp();
  try {
    await drawAPanel(window, { parts: '1' });
    await window.keyboard.press('ControlOrMeta+n');
    await drawAPanel(window, { parts: '1' });
    await renameProject(window, 'Second');
    const dialog = window.getByTestId('unsaved-projects-dialog');

    // One question, naming both; Cancel is where focus starts (U.27).
    await requestClose(app);
    await expect(dialog.getByTestId('unsaved-projects')).toHaveText(/Untitled[\s\S]*Second/);
    await expect(dialog.getByTestId('unsaved-projects-cancel')).toBeFocused();
    await expect(window.getByTestId('unsaved-dialog')).toHaveCount(0);

    // Cancel keeps the window and both projects.
    await dialog.getByTestId('unsaved-projects-cancel').click();
    await expect(dialog).toHaveCount(0);
    await expect(window.getByTestId('tab-strip').getByRole('tab')).toHaveCount(2);

    // Save all stops at the first save the maker backs out of: the window stays.
    await app.evaluate(({ dialog: native }) => {
      native.showSaveDialog = async () => ({ canceled: true, filePath: '' });
    });
    await requestClose(app);
    await dialog.getByTestId('unsaved-projects-save').click();
    await expect(dialog).toHaveCount(0);
    expect(app.windows()).toHaveLength(1);

    // Don't save lets them all go.
    await requestClose(app);
    expect(await clickToClose(app, dialog.getByTestId('unsaved-projects-discard'))).toBe(true);
  } finally {
    await closeApp(app);
  }
});

test('a reload asks as a close does', async () => {
  // Electron's default menu offers View › Reload (Ctrl+R), which unloads the
  // page exactly as a close does — and threw the work away just as silently.
  const { app, window } = await openApp();
  try {
    await drawAPanel(window, { parts: '1' });
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.webContents.reload(),
    );
    const dialog = window.getByTestId('unsaved-dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByTestId('unsaved-cancel').click();
    await expectPieces(window, '1');
  } finally {
    await closeApp(app);
  }
});

test('undoing back to what was saved is not unsaved', async () => {
  const { app, window } = await openApp();
  try {
    await drawAPanel(window, { parts: '1' });
    await expect(window.getByTestId('announce-save')).toHaveText('Unsaved changes');
    await window.getByTestId('undo').click();
    await expectPieces(window, '0');
    await expect(window.getByTestId('announce-save')).not.toHaveText('Unsaved changes');

    await requestClose(app);
    expect(await closed(app)).toBe(true);
  } finally {
    await closeApp(app);
  }
});
