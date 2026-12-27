import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { closeApp } from './closeApp.js';
import { launchApp } from './launchApp.js';
import { closeActiveTab, fromProjectMenu } from './projectMenu.js';
import { expectFeatures, expectPieces } from './counts.js';

/** Saving, and saving with a field still being typed in. */

test('saves a project and reopens it with its parameters intact', async () => {
  // The point of a native format rather than exporting to PDF: a saved
  // pattern comes back as an editable 105 x 75 rectangle with named parts,
  // not as anonymous curves.
  const target = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-')), 'project.lcp');
  const instance = await launchApp();

  try {
    const window = await instance.firstWindow();
    await window.waitForLoadState('domcontentloaded');

    // Native dialogs cannot be driven from a test, so answer them directly.
    await instance.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
    }, target);

    const box = await window.getByTestId('editor-canvas').boundingBox();
    await window.getByTestId('tool-rectangle').click();
    await window.mouse.move(box!.x + 150, box!.y + 150);
    await window.mouse.down();
    await window.mouse.move(box!.x + 330, box!.y + 270, { steps: 5 });
    await window.mouse.up();

    const panel = window.getByTestId('property-panel');
    const setField = async (label: string, value: string): Promise<void> => {
      const input = panel.locator('label', { hasText: new RegExp(`^${label}`) }).locator('input');
      await input.fill(value);
      await input.press('Enter');
    };
    await setField('Width', '105');
    await setField('Height', '75');
    for (const corner of [
      'Top-left corner radius',
      'Top-right corner radius',
      'Bottom-left corner radius',
      'Bottom-right corner radius',
    ])
      await setField(corner, '8');
    await window.getByTestId('part-name').fill('Card holder');

    // The dot marks unsaved changes.
    await expect(window.getByTestId('announce-save')).toHaveText('Unsaved changes');
    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('announce-save')).not.toHaveText('Unsaved changes');
    expect(existsSync(target)).toBe(true);

    // Throw the work away, then get it back from disk.
    await window.getByTestId('tool-select').click();
    await window
      .getByTestId('parts-list')
      .getByRole('treeitem', { name: /Outline/ })
      .click();
    await window.keyboard.press('Delete');
    // The emptied part stays until it is removed on purpose (ADR 0009).
    await expectFeatures(window, '0');

    // The delete is unsaved work, so closing its tab asks first (5.3a, 8.12);
    // throwing it away is the point of this step. Then read from disk again.
    await closeActiveTab(window, { discard: true });
    await fromProjectMenu(window, 'open');
    await expectPieces(window, '1');
    await expect(window.getByTestId('parts-list')).toContainText('Card holder');

    // Reopened as parameters, so the geometry recomputes to the same numbers.
    await window
      .getByTestId('parts-list')
      .getByRole('treeitem', { name: /Outline/ })
      .click();
    await expect(panel.locator('.readout').first()).toContainText('346.27 mm');

    // Opening is not an edit, so there is nothing to undo back into.
    await expect(window.getByTestId('undo')).toBeDisabled();
  } finally {
    await closeApp(instance);
    rmSync(target, { force: true });
  }
});

test('Ctrl+S from a field saves what was typed in it, without Enter (never lose work)', async () => {
  const target = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-')), 'field.lcp');
  const instance = await launchApp();
  try {
    const window = await instance.firstWindow();
    await window.waitForLoadState('domcontentloaded');
    await instance.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
    }, target);

    const box = await window.getByTestId('editor-canvas').boundingBox();
    await window.getByTestId('tool-rectangle').click();
    await window.mouse.move(box!.x + 150, box!.y + 150);
    await window.mouse.down();
    await window.mouse.move(box!.x + 330, box!.y + 270, { steps: 5 });
    await window.mouse.up();

    // A number typed and left pending: neither Enter nor a blur has committed it.
    const width = window
      .getByTestId('property-panel')
      .locator('label', { hasText: /^Width/ })
      .locator('input');
    await width.fill('87');
    await expect(width).toBeFocused();
    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
    await expect(width).toHaveValue('87');
    // The maker's place is still the field they typed in.
    await expect(width).toBeFocused();

    // Read back from disk: the typed width is in the file.
    await closeActiveTab(window);
    await fromProjectMenu(window, 'open');
    await window
      .getByTestId('parts-list')
      .getByRole('treeitem', { name: /Outline/ })
      .click();
    await expect(width).toHaveValue('87');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
  } finally {
    await closeApp(instance);
    rmSync(target, { force: true });
  }
});

test('Ctrl+S from the tab name field saves the name typed, without Enter', async () => {
  const target = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-')), 'name.lcp');
  const instance = await launchApp();
  try {
    const window = await instance.firstWindow();
    await window.waitForLoadState('domcontentloaded');
    await instance.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
    }, target);

    await fromProjectMenu(window, 'rename');
    await window.getByTestId('project-name-input').fill('Pending name');
    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');

    await closeActiveTab(window);
    await fromProjectMenu(window, 'open');
    await expect(window.getByTestId('project-tab')).toContainText('Pending name');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
  } finally {
    await closeApp(instance);
    rmSync(target, { force: true });
  }
});

test('Ctrl+S from the tab name field of a saved project waits for the file rename', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'leathercad-e2e-rename-'));
  const target = join(folder, 'Old name.lcp');
  const instance = await launchApp();
  try {
    const window = await instance.firstWindow();
    await window.waitForLoadState('domcontentloaded');
    await instance.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
    }, target);

    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
    expect(readdirSync(folder)).toEqual(['Old name.lcp']);

    await fromProjectMenu(window, 'rename');
    await window.getByTestId('project-name-input').fill('New name');
    await window.keyboard.press('ControlOrMeta+S');

    await expect(window.getByTestId('project-tab')).toContainText('New name');
    await expect(window.getByTestId('announce-save')).toHaveText('Saved');
    await expect(window.getByTestId('project-tab')).not.toHaveClass(/unsaved/);
    // One file, the renamed one: the save did not write to the old path.
    expect(readdirSync(folder)).toEqual(['New name.lcp']);
    expect(statSync(join(folder, 'New name.lcp')).size).toBeGreaterThan(0);
  } finally {
    await closeApp(instance);
    rmSync(folder, { recursive: true, force: true });
  }
});
