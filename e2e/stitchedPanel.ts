import { expect, type Locator, type Page } from '@playwright/test';

import { expectFeatures } from './counts.js';

/**
 * Opens the problems drawer under the canvas, which starts collapsed to its
 * handle (F.2). The handle already says the verdict; the rows need it open.
 */
export async function openProblems(window: Page): Promise<void> {
  const toggle = window.getByTestId('problems-toggle');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

/** A panel with a stitch line and holes, the outline selected. */
export async function stitchedPanel(window: Page): Promise<Locator> {
  const box = await window.getByTestId('editor-canvas').boundingBox();

  await window.getByTestId('tool-rectangle').click();
  await window.mouse.move(box!.x + 250, box!.y + 250);
  await window.mouse.down();
  await window.mouse.move(box!.x + 550, box!.y + 450, { steps: 5 });
  await window.mouse.up();

  const panel = window.getByTestId('property-panel');
  await panel.getByTestId('add-stitch-line').click();
  // A derived feature says what it follows, and it can be changed.
  await expect(panel.getByTestId('follows')).toContainText('Outline');
  await panel.getByTestId('add-stitch-holes').click();
  await expectFeatures(window, '3');

  await window.getByTestId('parts-list').getByText('Outline').click();
  return panel;
}
