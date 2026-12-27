import { expect, test } from '@playwright/test';
import { withApp } from './launchApp.js';
import { expectFeatures, expectPieces } from './counts.js';

/** Edit Points: moving, adding, removing and rounding a drawn outline's points (3.9). */

test('Edit Points moves, adds and removes the points of a drawn outline (3.9c)', async () => {
  await withApp(async (window) => {
    const box = await window.getByTestId('editor-canvas').boundingBox();
    const at = (x: number, y: number) => ({ x: box!.x + x, y: box!.y + y });
    const click = async (x: number, y: number) => {
      await window.mouse.move(at(x, y).x, at(x, y).y);
      await window.mouse.down();
      await window.mouse.up();
    };

    // A drawn triangle, closed on its first point: an outline made of points.
    await window.getByTestId('tool-polyline').click();
    await click(250, 200);
    await click(500, 200);
    await click(500, 400);
    await click(250, 200);
    await expectPieces(window, '1');
    await window.getByTestId('parts-list').getByText('Outline').click();

    const panel = window.getByTestId('property-panel');
    const area = panel.locator('.readout', { hasText: 'Area' });
    const before = await area.textContent();

    // N, the key the rail and the menu show.
    await window.keyboard.press('n');
    await expect(window.getByTestId('tool-points')).toHaveClass(/active/);
    await expect(window.getByTestId('tool-how-to')).toContainText('Drag a point');

    // Drag the right-angle corner out: the outline grows.
    await window.mouse.move(at(500, 400).x, at(500, 400).y);
    await window.mouse.down();
    await window.mouse.move(at(560, 460).x, at(560, 460).y, { steps: 6 });
    await window.mouse.up();
    await expect(area).not.toHaveText(before!);

    // One step to undo the whole drag.
    await window.getByTestId('undo').click();
    await expect(area).toHaveText(before!);

    // Press the top edge to add a point there, pull it up, then remove it
    // again with Delete: the triangle is back.
    await window.mouse.move(at(375, 200).x, at(375, 200).y);
    await window.mouse.down();
    await window.mouse.move(at(375, 150).x, at(375, 150).y, { steps: 6 });
    await window.mouse.up();
    await expect(area).not.toHaveText(before!);
    await window.keyboard.press('Delete');
    await expect(area).toHaveText(before!);
    // Delete took the point, not the outline.
    await expectFeatures(window, '1');
  });
});

test('Edit Points rounds a corner to the radius in the work bar, and R again sharpens it (3.9d)', async () => {
  await withApp(async (window) => {
    const box = await window.getByTestId('editor-canvas').boundingBox();
    const at = (x: number, y: number) => ({ x: box!.x + x, y: box!.y + y });
    const click = async (x: number, y: number) => {
      await window.mouse.move(at(x, y).x, at(x, y).y);
      await window.mouse.down();
      await window.mouse.up();
    };

    // A drawn square, 250 px a side.
    await window.getByTestId('tool-polyline').click();
    await click(250, 150);
    await click(500, 150);
    await click(500, 400);
    await click(250, 400);
    await click(250, 150);
    await expectPieces(window, '1');
    await window.getByTestId('parts-list').getByText('Outline').click();

    const area = window.getByTestId('property-panel').locator('.readout', { hasText: 'Area' });
    const square = await area.textContent();

    await window.keyboard.press('n');
    const radius = window
      .getByTestId('tool-options')
      .locator('label', { hasText: 'Corner radius' })
      .locator('input');
    await radius.fill('10');
    await radius.press('Enter');

    // Pick the corner, then R: the corner is rounded, the area a little less.
    await click(500, 400);
    await window.keyboard.press('r');
    await expect(area).not.toHaveText(square!);
    // R was the rounding's, not the Rectangle tool's.
    await expect(window.getByTestId('tool-points')).toHaveClass(/active/);

    // R again, on the rounding still picked: the square is back.
    await window.keyboard.press('r');
    await expect(area).toHaveText(square!);
  });
});
