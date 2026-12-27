import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { closeApp } from './closeApp.js';
import { launchApp, withApp } from './launchApp.js';
import { closeActiveTab, fromProjectMenu } from './projectMenu.js';
import { expectFeatures, expectPieces } from './counts.js';

/** Text labels. */

test('a label is placed on a part, typed in the panel, and survives a save', async () => {
  // Slice 4.11b. The words are the user's own, so unlike a part caption they
  // are stored — as words, a place and a size, never as outlines.
  const target = join(mkdtempSync(join(tmpdir(), 'leathercad-e2e-')), 'label.lcp');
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
    await window.mouse.move(box!.x + 200, box!.y + 200);
    await window.mouse.down();
    await window.mouse.move(box!.x + 500, box!.y + 380, { steps: 5 });
    await window.mouse.up();

    // One click places it; the panel is where it is typed.
    await window.getByTestId('tool-text').click();
    // Wait for the mode to actually be on: clicking and placing in the same
    // breath races React, as the fold-line test found.
    await expect(window.getByTestId('tool-text')).toHaveClass(/active/);
    await window.mouse.move(box!.x + 260, box!.y + 300);
    await window.mouse.down();
    await window.mouse.up();

    await expectFeatures(window, '2');
    const panel = window.getByTestId('property-panel');
    const text = panel.getByTestId('label-text');
    await expect(text).toHaveValue('Text');

    await text.fill('Zszyć przed klejeniem');
    // The parts list follows the words, so the label is findable by what it says.
    await expect(window.getByTestId('parts-list')).toContainText('Zszyć przed klejeniem');

    await window.keyboard.press('ControlOrMeta+S');
    await expect(window.getByTestId('announce-save')).not.toHaveText('Unsaved changes');

    // Throw it away and get it back from disk, at format version 5.
    await window.getByTestId('tool-select').click();
    await window.getByTestId('parts-list').getByRole('treeitem', { name: /Zszyć/ }).click();
    await window.keyboard.press('Delete');
    await expectFeatures(window, '1');

    // Unsaved, so closing its tab asks first (5.3a, 8.12), and throwing it
    // away is the point. Then read from disk again.
    await closeActiveTab(window, { discard: true });
    await fromProjectMenu(window, 'open');
    await expectFeatures(window, '2');
    await expect(window.getByTestId('parts-list')).toContainText('Zszyć przed klejeniem');

    // Back as parameters: the panel can still retype it.
    await window.getByTestId('parts-list').getByRole('treeitem', { name: /Zszyć/ }).click();
    await expect(panel.getByTestId('label-text')).toHaveValue('Zszyć przed klejeniem');
  } finally {
    await closeApp(instance);
    rmSync(target, { force: true });
  }
});

test('placing a label with no part selected changes nothing, and says why', async () => {
  await withApp(async (window) => {
    const box = await window.getByTestId('editor-canvas').boundingBox();

    await window.getByTestId('tool-text').click();
    // Wait for the mode to actually be on: clicking and placing in the same
    // breath races React, as the fold-line test found.
    await expect(window.getByTestId('tool-text')).toHaveClass(/active/);
    await window.mouse.move(box!.x + 300, box!.y + 300);
    await window.mouse.down();
    await window.mouse.up();

    // A label belongs to a part, like a fold line does.
    await expect(window.getByTestId('tool-notice')).toContainText('Select a part');
    await expect(window.getByTestId('tool-notice')).toContainText('label');
    await expectFeatures(window, '0');
    await expectPieces(window, '0');
  });
});

test('a label cannot be flipped, and the button says why', async () => {
  // Slice 3.7b keeps this a deliberate restriction: a mirror is a similarity,
  // so without refusing it the words would come out rotated rather than
  // reflected. What a mirrored label should mean is 4.8's question.
  await withApp(async (window) => {
    const box = await window.getByTestId('editor-canvas').boundingBox();
    await window.getByTestId('tool-rectangle').click();
    await window.mouse.move(box!.x + 250, box!.y + 250);
    await window.mouse.down();
    await window.mouse.move(box!.x + 520, box!.y + 400, { steps: 5 });
    await window.mouse.up();

    await window.getByTestId('tool-text').click();
    await expect(window.getByTestId('tool-text')).toHaveClass(/active/);
    await window.mouse.move(box!.x + 300, box!.y + 320);
    await window.mouse.down();
    await window.mouse.up();

    const panel = window.getByTestId('property-panel');
    await expect(panel.getByTestId('label-text')).toHaveValue('Text');

    // Offered, but not as something that would quietly do nothing.
    await expect(panel.getByTestId('flip-horizontal')).toBeDisabled();
    // And it says why where it can be read, not in a tooltip on a control that
    // cannot be hovered (F.1) — once for the pair, since both share the reason.
    const flipRow = panel.locator('.reasoned-row', { has: window.getByTestId('flip-horizontal') });
    const reason = flipRow.getByTestId('reason');
    await expect(reason).toHaveCount(1);
    await expect(reason).toBeVisible();

    // The panel still flips the panel itself.
    await window.getByTestId('parts-list').getByText('Outline').click();
    await expect(panel.getByTestId('flip-horizontal')).toBeEnabled();
  });
});
