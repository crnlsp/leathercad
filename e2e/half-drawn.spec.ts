import { expect, test, type Page } from '@playwright/test';

import { closeApp } from './closeApp.js';
import { expectFeatures } from './counts.js';
import { openApp } from './launchApp.js';

/** What 1.8's QA found a maker could lose, or put on the wrong piece, while drawing. */

const at = async (window: Page, x: number, y: number): Promise<{ x: number; y: number }> => {
  const box = (await window.getByTestId('editor-canvas').boundingBox())!;
  return { x: box.x + x, y: box.y + y };
};

async function click(window: Page, x: number, y: number): Promise<void> {
  const p = await at(window, x, y);
  await window.mouse.move(p.x, p.y);
  await window.mouse.down();
  await window.mouse.up();
}

/** A rectangle by two clicks, with the tool left on. */
async function rectangle(window: Page, x: number, y: number): Promise<void> {
  await click(window, x, y);
  await click(window, x + 180, y + 180);
}

test('Undo half-way through a shape takes that shape back, by key and by button, and leaves the finished one', async () => {
  const { app, window } = await openApp({ size: [1440, 900] });
  try {
    await window.getByTestId('tool-rectangle').click();
    await rectangle(window, 120, 200);
    await expectFeatures(window, 1);

    await click(window, 420, 200);
    await window.keyboard.press('ControlOrMeta+z');
    // The tool is idle again: a move draws nothing, and two clicks are a whole new rectangle.
    await expectFeatures(window, 1);
    await click(window, 420, 200);
    await window.getByTestId('undo').click();
    await expectFeatures(window, 1);
    await rectangle(window, 420, 200);
    await expectFeatures(window, 2);

    // With nothing under way it is the document's again.
    await window.keyboard.press('ControlOrMeta+z');
    await expectFeatures(window, 1);
  } finally {
    await closeApp(app);
  }
});

test('a rivet goes on the piece it is clicked on, not the one still selected', async () => {
  const { app, window } = await openApp({ size: [1440, 900] });
  try {
    await window.getByTestId('tool-rectangle').click();
    await rectangle(window, 120, 200);
    await rectangle(window, 420, 200);
    await window.getByTestId('tool-hardware').click();
    await click(window, 210, 290);
    await expectFeatures(window, 3);
    const pieces = window.getByRole('treeitem', { level: 1 });
    await expect(pieces).toHaveCount(2);
    await expect(window.getByTestId('problems-toggle')).toContainText('Nothing to fix');
  } finally {
    await closeApp(app);
  }
});
